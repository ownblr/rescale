from __future__ import annotations

from django.db import transaction
from django.db.models import F
from django.utils import timezone

from jobs.models import (
    AuditEventType,
    Job,
    JobAuditLog,
    JobCondition,
    JobLifecycleStatus,
    JobStatus,
    JobStatusCategory,
)


class JobNotFound(Exception):
    pass


class OptimisticLockError(Exception):
    def __init__(self, expected_version, actual_version):
        self.expected_version = expected_version
        self.actual_version = actual_version


class InvalidTransitionError(Exception):
    def __init__(self, from_status, to_status):
        self.from_status = from_status
        self.to_status = to_status
        super().__init__(from_status, to_status)


class ConditionAlreadyActiveError(Exception):
    def __init__(self, condition):
        self.condition = condition
        super().__init__(condition)


class ConditionNotActiveError(Exception):
    def __init__(self, condition):
        self.condition = condition
        super().__init__(condition)


class TerminalLifecycleConditionError(Exception):
    """Raised when attempting to add a condition while lifecycle is terminal."""

    def __init__(self, lifecycle_status: str):
        self.lifecycle_status = lifecycle_status
        super().__init__(
            "Cannot add conditions while the job is in a terminal lifecycle state "
            f"({lifecycle_status})."
        )


# Lifecycle phases where operational condition flags must not be added (finished or aborted runs).
_TERMINAL_LIFECYCLE_FOR_CONDITIONS = frozenset(
    {
        JobLifecycleStatus.COMPLETED,
        JobLifecycleStatus.FAILED,
        JobLifecycleStatus.CANCELLED,
    }
)

VALID_TRANSITIONS = {
    JobLifecycleStatus.PENDING: [
        JobLifecycleStatus.RUNNING,
        JobLifecycleStatus.CANCELLED,
    ],
    JobLifecycleStatus.RUNNING: [
        JobLifecycleStatus.COMPLETED,
        JobLifecycleStatus.FAILED,
        JobLifecycleStatus.CANCELLED,
    ],
    JobLifecycleStatus.COMPLETED: [],
    JobLifecycleStatus.FAILED: [JobLifecycleStatus.PENDING],
    JobLifecycleStatus.CANCELLED: [JobLifecycleStatus.PENDING],
}


def _job_snapshot(job: Job) -> dict:
    """Return a JSON-serializable dict of job fields for audit before/after snapshots."""
    active_conditions = list(
        JobStatus.objects.filter(
            job=job,
            category=JobStatusCategory.CONDITION,
            is_active=True,
        ).values_list("status_type", flat=True)
    )
    return {
        "id": str(job.id),
        "name": job.name,
        "lifecycle_status": job.lifecycle_status,
        "version": job.version,
        "active_conditions": active_conditions,
        "is_deleted": job.is_deleted,
    }


def _ensure_job_exists_for_read(job_id) -> None:
    """Raise JobNotFound if no non-deleted job exists with the given id."""
    if not Job.objects.filter(id=job_id).exists():
        raise JobNotFound()


@transaction.atomic
def create_job(name: str, session_key: str, request_id: str) -> Job:
    """Create a new job in PENDING lifecycle state with initial status and audit row."""
    job = Job.objects.create(
        name=name,
        lifecycle_status=JobLifecycleStatus.PENDING,
        version=1,
    )
    JobStatus.objects.create(
        job=job,
        category=JobStatusCategory.LIFECYCLE,
        status_type=JobLifecycleStatus.PENDING,
        is_active=True,
    )
    JobAuditLog.objects.create(
        job=job,
        event_type=AuditEventType.JOB_CREATED,
        before_state=None,
        after_state=_job_snapshot(job),
        session_key=session_key,
        request_id=request_id,
    )
    return job


@transaction.atomic
def transition_job(
    job_id,
    to_status: str,
    version: int,
    session_key: str,
    request_id: str,
    notes: str = "",
) -> Job:
    """Move the job lifecycle forward per VALID_TRANSITIONS with row lock and version check.

    Uses select_for_update() on the job row inside transaction.atomic() so concurrent
    transitions serialize. Mismatched ``version`` raises OptimisticLockError (maps to 409).
    """
    try:
        job = Job.all_objects.select_for_update().get(id=job_id, is_deleted=False)
    except Job.DoesNotExist as exc:
        raise JobNotFound() from exc

    if job.version != version:
        raise OptimisticLockError(version, job.version)

    current = job.lifecycle_status
    allowed = VALID_TRANSITIONS.get(current, [])
    if to_status not in allowed:
        raise InvalidTransitionError(from_status=current, to_status=to_status)

    before_state = _job_snapshot(job)

    JobStatus.objects.filter(
        job=job,
        category=JobStatusCategory.LIFECYCLE,
        is_active=True,
    ).update(is_active=False)

    JobStatus.objects.create(
        job=job,
        category=JobStatusCategory.LIFECYCLE,
        status_type=to_status,
        is_active=True,
        notes=notes,
    )

    Job.objects.filter(pk=job.pk).update(
        lifecycle_status=to_status,
        version=F("version") + 1,
        updated_at=timezone.now(),
    )
    job.refresh_from_db()

    JobAuditLog.objects.create(
        job=job,
        event_type=AuditEventType.LIFECYCLE_TRANSITIONED,
        before_state=before_state,
        after_state=_job_snapshot(job),
        session_key=session_key,
        request_id=request_id,
    )
    return job


@transaction.atomic
def add_condition(
    job_id,
    condition: str,
    session_key: str,
    request_id: str,
    notes: str = "",
) -> Job:
    """Activate a CONDITION category status on the job if not already active."""
    try:
        job = Job.all_objects.select_for_update().get(id=job_id, is_deleted=False)
    except Job.DoesNotExist as exc:
        raise JobNotFound() from exc

    valid = {c.value for c in JobCondition}
    if condition not in valid:
        raise ValueError(f"Invalid condition: {condition!r}; must be one of {sorted(valid)}")

    if job.lifecycle_status in _TERMINAL_LIFECYCLE_FOR_CONDITIONS:
        raise TerminalLifecycleConditionError(job.lifecycle_status)

    if JobStatus.objects.filter(
        job=job,
        category=JobStatusCategory.CONDITION,
        status_type=condition,
        is_active=True,
    ).exists():
        raise ConditionAlreadyActiveError(condition)

    before_state = _job_snapshot(job)

    JobStatus.objects.create(
        job=job,
        category=JobStatusCategory.CONDITION,
        status_type=condition,
        is_active=True,
        notes=notes,
    )

    job.refresh_from_db()

    JobAuditLog.objects.create(
        job=job,
        event_type=AuditEventType.CONDITION_ADDED,
        before_state=before_state,
        after_state=_job_snapshot(job),
        session_key=session_key,
        request_id=request_id,
    )
    job.refresh_from_db()
    return job


@transaction.atomic
def remove_condition(
    job_id,
    condition: str,
    session_key: str,
    request_id: str,
) -> Job:
    """Deactivate an active CONDITION status for the job."""
    try:
        job = Job.all_objects.select_for_update().get(id=job_id, is_deleted=False)
    except Job.DoesNotExist as exc:
        raise JobNotFound() from exc

    valid = {c.value for c in JobCondition}
    if condition not in valid:
        raise ValueError(f"Invalid condition: {condition!r}; must be one of {sorted(valid)}")

    before_state = _job_snapshot(job)

    qs = JobStatus.objects.select_for_update().filter(
        job=job,
        category=JobStatusCategory.CONDITION,
        status_type=condition,
        is_active=True,
    )
    if not qs.exists():
        raise ConditionNotActiveError(condition)

    qs.update(is_active=False)

    job.refresh_from_db()

    JobAuditLog.objects.create(
        job=job,
        event_type=AuditEventType.CONDITION_REMOVED,
        before_state=before_state,
        after_state=_job_snapshot(job),
        session_key=session_key,
        request_id=request_id,
    )
    job.refresh_from_db()
    return job


@transaction.atomic
def delete_job(job_id, session_key: str, request_id: str) -> None:
    """Soft-delete the job and append a JOB_DELETED audit entry."""
    try:
        job = Job.all_objects.select_for_update().get(id=job_id, is_deleted=False)
    except Job.DoesNotExist as exc:
        raise JobNotFound() from exc

    before_state = _job_snapshot(job)
    now = timezone.now()
    Job.objects.filter(pk=job.pk).update(
        is_deleted=True,
        deleted_at=now,
        updated_at=now,
    )
    job.refresh_from_db()

    JobAuditLog.objects.create(
        job=job,
        event_type=AuditEventType.JOB_DELETED,
        before_state=before_state,
        after_state=None,
        session_key=session_key,
        request_id=request_id,
    )


def bulk_delete_jobs(
    job_ids: list[str],
    session_key: str,
    request_id: str,
) -> dict[str, int]:
    """
    Soft-delete multiple jobs in a single transaction.
    Jobs already deleted are silently skipped.
    Returns {"deleted": N, "not_found": M}
    """
    with transaction.atomic():
        jobs = list(
            Job.objects.select_for_update().filter(
                id__in=job_ids,
            )
        )
        found_ids = {str(j.id) for j in jobs}
        not_found = len(job_ids) - len(found_ids)
        now = timezone.now()
        deleted = 0
        for job in jobs:
            before = _job_snapshot(job)
            Job.objects.filter(pk=job.pk).update(
                is_deleted=True,
                deleted_at=now,
                updated_at=now,
            )
            JobAuditLog.objects.create(
                job=job,
                event_type=AuditEventType.JOB_DELETED,
                before_state=before,
                after_state=None,
                session_key=session_key,
                request_id=request_id,
            )
            deleted += 1
        return {"deleted": deleted, "not_found": not_found}


def bulk_transition_jobs(
    job_ids: list[str],
    to_status: str,
    session_key: str,
    request_id: str,
) -> dict[str, int]:
    """
    Transition multiple jobs to to_status where the transition
    is valid per VALID_TRANSITIONS. Jobs where the transition
    is invalid are skipped without raising — caller receives
    a count of skipped jobs.
    Returns {"transitioned": N, "skipped": M, "not_found": K}
    """
    with transaction.atomic():
        jobs = list(
            Job.objects.select_for_update().filter(
                id__in=job_ids,
            )
        )
        found_ids = {str(j.id) for j in jobs}
        not_found = len(job_ids) - len(found_ids)
        transitioned = 0
        skipped = 0
        for job in jobs:
            allowed = VALID_TRANSITIONS.get(
                job.lifecycle_status, []
            )
            if to_status not in allowed:
                skipped += 1
                continue
            before = _job_snapshot(job)
            JobStatus.objects.filter(
                job=job,
                category=JobStatusCategory.LIFECYCLE,
                is_active=True,
            ).update(is_active=False)
            JobStatus.objects.create(
                job=job,
                category=JobStatusCategory.LIFECYCLE,
                status_type=to_status,
                is_active=True,
                notes="",
            )
            Job.objects.filter(pk=job.pk).update(
                lifecycle_status=to_status,
                version=F("version") + 1,
                updated_at=timezone.now(),
            )
            job.refresh_from_db()
            JobAuditLog.objects.create(
                job=job,
                event_type=AuditEventType.LIFECYCLE_TRANSITIONED,
                before_state=before,
                after_state=_job_snapshot(job),
                session_key=session_key,
                request_id=request_id,
            )
            transitioned += 1
        return {
            "transitioned": transitioned,
            "skipped": skipped,
            "not_found": not_found,
        }


def get_job_history(job_id):
    """Return JobStatus rows for the job ordered by timestamp descending."""
    _ensure_job_exists_for_read(job_id)
    return JobStatus.objects.filter(job_id=job_id).order_by("-timestamp")


def get_job_audit_log(job_id):
    """Return JobAuditLog rows for the job ordered by timestamp descending."""
    _ensure_job_exists_for_read(job_id)
    return JobAuditLog.objects.filter(job_id=job_id).order_by("-timestamp")
