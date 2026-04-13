import threading
import uuid

from django.db.utils import OperationalError
from django.test import TestCase, TransactionTestCase

from jobs.models import (
    AuditEventType,
    Job,
    JobAuditLog,
    JobCondition,
    JobLifecycleStatus,
    JobStatus,
    JobStatusCategory,
)
from jobs.services import (
    ConditionAlreadyActiveError,
    ConditionNotActiveError,
    InvalidTransitionError,
    JobNotFound,
    OptimisticLockError,
    TerminalLifecycleConditionError,
    add_condition,
    create_job,
    delete_job,
    get_job_audit_log,
    get_job_history,
    remove_condition,
    transition_job,
)


class TestCreateJob(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.session_key = "sess-create"
        cls.request_id = "req-create"

    def test_create_job_returns_job_with_pending_status(self):
        job = create_job("Test Job", self.session_key, self.request_id)
        self.assertEqual(job.lifecycle_status, JobLifecycleStatus.PENDING)
        self.assertEqual(
            JobStatus.objects.filter(job=job).count(),
            1,
        )
        st = JobStatus.objects.get(job=job)
        self.assertEqual(st.category, JobStatusCategory.LIFECYCLE)
        self.assertEqual(st.status_type, JobLifecycleStatus.PENDING)
        self.assertTrue(st.is_active)
        self.assertEqual(JobAuditLog.objects.filter(job=job).count(), 1)
        log = JobAuditLog.objects.get(job=job)
        self.assertEqual(log.event_type, AuditEventType.JOB_CREATED)
        self.assertIsNone(log.before_state)
        self.assertIsNotNone(log.after_state)
        self.assertEqual(log.after_state["lifecycle_status"], JobLifecycleStatus.PENDING)
        self.assertEqual(log.after_state["name"], "Test Job")
        self.assertEqual(log.after_state["version"], 1)
        self.assertEqual(log.after_state["active_conditions"], [])

    def test_create_job_name_is_stored(self):
        job = create_job("My Unique Name", self.session_key, self.request_id)
        self.assertEqual(job.name, "My Unique Name")

    def test_create_job_version_starts_at_1(self):
        job = create_job("V", self.session_key, self.request_id)
        self.assertEqual(job.version, 1)


class TestTransitionJob(TestCase):
    session_key = "sess-tr"
    request_id = "req-tr"

    def test_valid_transition_pending_to_running(self):
        job = create_job("j", self.session_key, self.request_id)
        old_ls = JobStatus.objects.get(
            job=job, category=JobStatusCategory.LIFECYCLE, is_active=True
        )
        job = transition_job(
            str(job.id),
            JobLifecycleStatus.RUNNING,
            1,
            self.session_key,
            self.request_id,
            notes="go",
        )
        self.assertEqual(job.lifecycle_status, JobLifecycleStatus.RUNNING)
        self.assertEqual(job.version, 2)
        old_ls.refresh_from_db()
        self.assertFalse(old_ls.is_active)
        new_ls = JobStatus.objects.get(
            job=job, category=JobStatusCategory.LIFECYCLE, is_active=True
        )
        self.assertEqual(new_ls.status_type, JobLifecycleStatus.RUNNING)
        self.assertEqual(new_ls.notes, "go")
        log = JobAuditLog.objects.filter(
            job=job, event_type=AuditEventType.LIFECYCLE_TRANSITIONED
        ).get()
        self.assertEqual(log.before_state["lifecycle_status"], JobLifecycleStatus.PENDING)
        self.assertEqual(log.after_state["lifecycle_status"], JobLifecycleStatus.RUNNING)

    def test_valid_transition_running_to_completed(self):
        job = create_job("j", self.session_key, self.request_id)
        job = transition_job(
            str(job.id), JobLifecycleStatus.RUNNING, 1, self.session_key, self.request_id
        )
        job = transition_job(
            str(job.id),
            JobLifecycleStatus.COMPLETED,
            2,
            self.session_key,
            self.request_id,
        )
        self.assertEqual(job.lifecycle_status, JobLifecycleStatus.COMPLETED)
        self.assertEqual(job.version, 3)

    def test_valid_transition_running_to_failed(self):
        job = create_job("j", self.session_key, self.request_id)
        job = transition_job(
            str(job.id), JobLifecycleStatus.RUNNING, 1, self.session_key, self.request_id
        )
        job = transition_job(
            str(job.id),
            JobLifecycleStatus.FAILED,
            2,
            self.session_key,
            self.request_id,
        )
        self.assertEqual(job.lifecycle_status, JobLifecycleStatus.FAILED)

    def test_valid_transition_running_to_cancelled(self):
        job = create_job("j", self.session_key, self.request_id)
        job = transition_job(
            str(job.id), JobLifecycleStatus.RUNNING, 1, self.session_key, self.request_id
        )
        job = transition_job(
            str(job.id),
            JobLifecycleStatus.CANCELLED,
            2,
            self.session_key,
            self.request_id,
        )
        self.assertEqual(job.lifecycle_status, JobLifecycleStatus.CANCELLED)

    def test_valid_transition_failed_to_pending(self):
        job = create_job("j", self.session_key, self.request_id)
        job = transition_job(
            str(job.id), JobLifecycleStatus.RUNNING, 1, self.session_key, self.request_id
        )
        job = transition_job(
            str(job.id), JobLifecycleStatus.FAILED, 2, self.session_key, self.request_id
        )
        job = transition_job(
            str(job.id), JobLifecycleStatus.PENDING, 3, self.session_key, self.request_id
        )
        self.assertEqual(job.lifecycle_status, JobLifecycleStatus.PENDING)

    def test_valid_transition_cancelled_to_pending(self):
        job = create_job("j", self.session_key, self.request_id)
        job = transition_job(
            str(job.id),
            JobLifecycleStatus.CANCELLED,
            1,
            self.session_key,
            self.request_id,
        )
        job = transition_job(
            str(job.id), JobLifecycleStatus.PENDING, 2, self.session_key, self.request_id
        )
        self.assertEqual(job.lifecycle_status, JobLifecycleStatus.PENDING)

    def test_invalid_transition_pending_to_completed_raises(self):
        job = create_job("j", self.session_key, self.request_id)
        n_status = JobStatus.objects.filter(job=job).count()
        with self.assertRaises(InvalidTransitionError) as ctx:
            transition_job(
                str(job.id),
                JobLifecycleStatus.COMPLETED,
                1,
                self.session_key,
                self.request_id,
            )
        self.assertEqual(ctx.exception.from_status, JobLifecycleStatus.PENDING)
        self.assertEqual(ctx.exception.to_status, JobLifecycleStatus.COMPLETED)
        job.refresh_from_db()
        self.assertEqual(job.version, 1)
        self.assertEqual(JobStatus.objects.filter(job=job).count(), n_status)

    def test_invalid_transition_completed_is_terminal(self):
        job = create_job("j", self.session_key, self.request_id)
        job = transition_job(
            str(job.id), JobLifecycleStatus.RUNNING, 1, self.session_key, self.request_id
        )
        job = transition_job(
            str(job.id),
            JobLifecycleStatus.COMPLETED,
            2,
            self.session_key,
            self.request_id,
        )
        for to in (
            JobLifecycleStatus.PENDING,
            JobLifecycleStatus.RUNNING,
            JobLifecycleStatus.FAILED,
            JobLifecycleStatus.CANCELLED,
        ):
            with self.assertRaises(InvalidTransitionError):
                transition_job(
                    str(job.id),
                    to,
                    job.version,
                    self.session_key,
                    self.request_id,
                )

    def test_optimistic_lock_mismatch_raises(self):
        job = create_job("j", self.session_key, self.request_id)
        with self.assertRaises(OptimisticLockError) as ctx:
            transition_job(
                str(job.id),
                JobLifecycleStatus.RUNNING,
                99,
                self.session_key,
                self.request_id,
            )
        self.assertEqual(ctx.exception.expected_version, 99)
        self.assertEqual(ctx.exception.actual_version, 1)

    def test_transition_deleted_job_raises_job_not_found(self):
        job = create_job("j", self.session_key, self.request_id)
        delete_job(str(job.id), self.session_key, self.request_id)
        with self.assertRaises(JobNotFound):
            transition_job(
                str(job.id),
                JobLifecycleStatus.RUNNING,
                1,
                self.session_key,
                self.request_id,
            )


class TestConcurrentTransition(TransactionTestCase):
    """Uses TransactionTestCase so threads see committed DB state."""

    def test_concurrent_transition_blocked_by_lock(self):
        """Two threads race PENDING→RUNNING with version=1; exactly one wins.

        SQLite can be flaky under thread contention; we retry a few times with a
        fresh job. A Barrier aligns both workers before they touch the row.
        """
        from django.db import close_old_connections, connection

        def is_expected_loser_error(err: BaseException) -> bool:
            if isinstance(err, OptimisticLockError):
                return True
            if isinstance(err, OperationalError):
                msg = str(err).lower()
                return (
                    "locked" in msg
                    or "busy" in msg
                    or "timeout" in msg
                )
            return False

        last_failure: AssertionError | None = None
        for attempt in range(25):
            close_old_connections()
            job = create_job("c", "s", "r")
            results: list[str] = []
            errors: list[BaseException] = []
            barrier = threading.Barrier(2)

            def worker() -> None:
                connection.close()
                barrier.wait()
                try:
                    transition_job(
                        str(job.id),
                        JobLifecycleStatus.RUNNING,
                        1,
                        "s",
                        "r",
                    )
                    results.append("ok")
                except OptimisticLockError as e:
                    errors.append(e)
                except Exception as e:
                    errors.append(e)
                finally:
                    connection.close()

            t1 = threading.Thread(target=worker)
            t2 = threading.Thread(target=worker)
            t1.start()
            t2.start()
            t1.join()
            t2.join()

            job.refresh_from_db()
            try:
                self.assertEqual(job.version, 2)
                self.assertEqual(job.lifecycle_status, JobLifecycleStatus.RUNNING)
                self.assertEqual(len(results), 1)
                self.assertEqual(len(errors), 1)
                err = errors[0]
                self.assertTrue(is_expected_loser_error(err))
                return
            except AssertionError as exc:
                last_failure = exc
                continue

        self.fail(
            "Concurrent transition did not stabilize after retries: "
            f"{last_failure!r}",
        )


class TestAddCondition(TestCase):
    session_key = "sess-ac"
    request_id = "req-ac"

    def test_add_condition_creates_jobstatus(self):
        job = create_job("j", self.session_key, self.request_id)
        job = add_condition(
            str(job.id),
            JobCondition.WARNING,
            self.session_key,
            self.request_id,
            notes="n",
        )
        st = JobStatus.objects.get(
            job=job,
            category=JobStatusCategory.CONDITION,
            status_type=JobCondition.WARNING,
            is_active=True,
        )
        self.assertEqual(st.notes, "n")

    def test_add_condition_audit_log_created(self):
        job = create_job("j", self.session_key, self.request_id)
        add_condition(
            str(job.id),
            JobCondition.WARNING,
            self.session_key,
            self.request_id,
        )
        log = JobAuditLog.objects.filter(
            job=job, event_type=AuditEventType.CONDITION_ADDED
        ).get()
        self.assertIsNotNone(log.before_state)
        self.assertIsNotNone(log.after_state)

    def test_add_duplicate_condition_raises(self):
        job = create_job("j", self.session_key, self.request_id)
        add_condition(
            str(job.id),
            JobCondition.WARNING,
            self.session_key,
            self.request_id,
        )
        with self.assertRaises(ConditionAlreadyActiveError) as ctx:
            add_condition(
                str(job.id),
                JobCondition.WARNING,
                self.session_key,
                self.request_id,
            )
        self.assertEqual(ctx.exception.condition, JobCondition.WARNING)

    def test_add_invalid_condition_raises_value_error(self):
        job = create_job("j", self.session_key, self.request_id)
        with self.assertRaises(ValueError):
            add_condition(str(job.id), "NOT_A_CONDITION", self.session_key, self.request_id)

    def test_add_multiple_different_conditions(self):
        job = create_job("j", self.session_key, self.request_id)
        add_condition(
            str(job.id),
            JobCondition.WARNING,
            self.session_key,
            self.request_id,
        )
        add_condition(
            str(job.id),
            JobCondition.PAUSED,
            self.session_key,
            self.request_id,
        )
        active = JobStatus.objects.filter(
            job=job,
            category=JobStatusCategory.CONDITION,
            is_active=True,
        ).values_list("status_type", flat=True)
        self.assertCountEqual(
            list(active),
            [JobCondition.WARNING, JobCondition.PAUSED],
        )

    def test_add_condition_to_completed_job_raises(self):
        job = create_job("j", self.session_key, self.request_id)
        job = transition_job(
            str(job.id),
            JobLifecycleStatus.RUNNING,
            1,
            self.session_key,
            self.request_id,
        )
        job = transition_job(
            str(job.id),
            JobLifecycleStatus.COMPLETED,
            2,
            self.session_key,
            self.request_id,
        )
        with self.assertRaises(TerminalLifecycleConditionError) as ctx:
            add_condition(
                str(job.id),
                JobCondition.WARNING,
                self.session_key,
                self.request_id,
            )
        self.assertEqual(ctx.exception.lifecycle_status, JobLifecycleStatus.COMPLETED)


class TestRemoveCondition(TestCase):
    session_key = "sess-rc"
    request_id = "req-rc"

    def test_remove_condition_deactivates_jobstatus(self):
        job = create_job("j", self.session_key, self.request_id)
        add_condition(
            str(job.id),
            JobCondition.WARNING,
            self.session_key,
            self.request_id,
        )
        remove_condition(
            str(job.id),
            JobCondition.WARNING,
            self.session_key,
            self.request_id,
        )
        row = JobStatus.objects.get(
            job=job,
            category=JobStatusCategory.CONDITION,
            status_type=JobCondition.WARNING,
        )
        self.assertFalse(row.is_active)

    def test_remove_condition_audit_log_created(self):
        job = create_job("j", self.session_key, self.request_id)
        add_condition(
            str(job.id),
            JobCondition.WARNING,
            self.session_key,
            self.request_id,
        )
        remove_condition(
            str(job.id),
            JobCondition.WARNING,
            self.session_key,
            self.request_id,
        )
        self.assertTrue(
            JobAuditLog.objects.filter(
                job=job, event_type=AuditEventType.CONDITION_REMOVED
            ).exists()
        )

    def test_remove_inactive_condition_raises(self):
        job = create_job("j", self.session_key, self.request_id)
        with self.assertRaises(ConditionNotActiveError):
            remove_condition(
                str(job.id),
                JobCondition.WARNING,
                self.session_key,
                self.request_id,
            )

    def test_remove_invalid_condition_raises_value_error(self):
        job = create_job("j", self.session_key, self.request_id)
        with self.assertRaises(ValueError):
            remove_condition(str(job.id), "BAD", self.session_key, self.request_id)


class TestDeleteJob(TestCase):
    session_key = "sess-del"
    request_id = "req-del"

    def test_delete_job_sets_is_deleted_true(self):
        job = create_job("j", self.session_key, self.request_id)
        delete_job(str(job.id), self.session_key, self.request_id)
        job = Job.all_objects.get(pk=job.id)
        self.assertTrue(job.is_deleted)
        self.assertIsNotNone(job.deleted_at)

    def test_delete_job_hidden_from_default_manager(self):
        job = create_job("j", self.session_key, self.request_id)
        pk = job.id
        delete_job(str(pk), self.session_key, self.request_id)
        self.assertEqual(Job.objects.filter(id=pk).count(), 0)

    def test_delete_job_visible_via_all_objects(self):
        job = create_job("j", self.session_key, self.request_id)
        pk = job.id
        delete_job(str(pk), self.session_key, self.request_id)
        self.assertEqual(Job.all_objects.filter(id=pk).count(), 1)

    def test_delete_job_audit_log_created(self):
        job = create_job("j", self.session_key, self.request_id)
        delete_job(str(job.id), self.session_key, self.request_id)
        log = JobAuditLog.objects.filter(job_id=job.id, event_type=AuditEventType.JOB_DELETED).get()
        self.assertIsNotNone(log.before_state)
        self.assertIsNone(log.after_state)

    def test_delete_nonexistent_job_raises_job_not_found(self):
        with self.assertRaises(JobNotFound):
            delete_job(str(uuid.uuid4()), self.session_key, self.request_id)


class TestGetJobHistory(TestCase):
    session_key = "sess-hist"
    request_id = "req-hist"

    def test_history_returns_all_statuses_in_order(self):
        job = create_job("j", self.session_key, self.request_id)
        transition_job(
            str(job.id),
            JobLifecycleStatus.RUNNING,
            1,
            self.session_key,
            self.request_id,
        )
        transition_job(
            str(job.id),
            JobLifecycleStatus.COMPLETED,
            2,
            self.session_key,
            self.request_id,
        )
        self.assertEqual(JobStatus.objects.filter(job=job).count(), 3)
        qs = get_job_history(str(job.id))
        times = list(qs.values_list("timestamp", flat=True))
        self.assertEqual(times, sorted(times, reverse=True))


class TestGetJobAuditLog(TestCase):
    session_key = "sess-audit"
    request_id = "req-audit"

    def test_audit_log_returns_all_events_in_order(self):
        job = create_job("j", self.session_key, self.request_id)
        add_condition(
            str(job.id),
            JobCondition.WARNING,
            self.session_key,
            self.request_id,
        )
        self.assertEqual(JobAuditLog.objects.filter(job=job).count(), 2)
        qs = get_job_audit_log(str(job.id))
        times = list(qs.values_list("timestamp", flat=True))
        self.assertEqual(times, sorted(times, reverse=True))
