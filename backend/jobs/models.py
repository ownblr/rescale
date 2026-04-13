import uuid

from django.db import models


class JobLifecycleStatus(models.TextChoices):
    PENDING = "PENDING", "PENDING"
    RUNNING = "RUNNING", "RUNNING"
    COMPLETED = "COMPLETED", "COMPLETED"
    FAILED = "FAILED", "FAILED"
    CANCELLED = "CANCELLED", "CANCELLED"


class JobCondition(models.TextChoices):
    WARNING = "WARNING", "WARNING"
    PAUSED = "PAUSED", "PAUSED"
    RESOURCE_CONSTRAINED = "RESOURCE_CONSTRAINED", "RESOURCE_CONSTRAINED"


class JobStatusCategory(models.TextChoices):
    LIFECYCLE = "LIFECYCLE", "LIFECYCLE"
    CONDITION = "CONDITION", "CONDITION"


class AuditEventType(models.TextChoices):
    JOB_CREATED = "JOB_CREATED", "JOB_CREATED"
    JOB_DELETED = "JOB_DELETED", "JOB_DELETED"
    LIFECYCLE_TRANSITIONED = "LIFECYCLE_TRANSITIONED", "LIFECYCLE_TRANSITIONED"
    CONDITION_ADDED = "CONDITION_ADDED", "CONDITION_ADDED"
    CONDITION_REMOVED = "CONDITION_REMOVED", "CONDITION_REMOVED"
    JOB_UPDATED = "JOB_UPDATED", "JOB_UPDATED"


_JOB_STATUS_TYPE_CHOICES = (
    *JobLifecycleStatus.choices,
    *JobCondition.choices,
)


class AllObjectsManager(models.Manager):
    """Unfiltered queryset (includes soft-deleted jobs)."""


class JobManager(models.Manager):
    """Default queryset: excludes soft-deleted jobs."""

    def get_queryset(self):
        return super().get_queryset().filter(is_deleted=False)


class Job(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=255)
    # lifecycle_status is NEVER written outside services.py (e.g. transition_job in transaction.atomic()).
    lifecycle_status = models.CharField(
        max_length=20,
        choices=JobLifecycleStatus.choices,
        default=JobLifecycleStatus.PENDING,
    )
    version = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    is_deleted = models.BooleanField(default=False)
    deleted_at = models.DateTimeField(null=True, blank=True)

    objects = JobManager()
    all_objects = AllObjectsManager()

    class Meta:
        ordering = ["-created_at", "-id"]
        base_manager_name = "all_objects"

    def __str__(self) -> str:
        return self.name


class JobStatus(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    job = models.ForeignKey(
        Job,
        on_delete=models.CASCADE,
        related_name="statuses",
    )
    category = models.CharField(
        max_length=20,
        choices=JobStatusCategory.choices,
    )
    status_type = models.CharField(
        max_length=30,
        choices=_JOB_STATUS_TYPE_CHOICES,
    )
    is_active = models.BooleanField(default=True)
    timestamp = models.DateTimeField(auto_now_add=True)
    notes = models.CharField(max_length=500, blank=True, default="")

    class Meta:
        ordering = ["-timestamp"]
        indexes = [
            models.Index(fields=["job", "-timestamp"]),
            models.Index(fields=["job", "category", "is_active"]),
        ]

    def __str__(self) -> str:
        return f"{self.job.name} — {self.status_type} ({self.category})"


class JobAuditLog(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    job = models.ForeignKey(
        Job,
        on_delete=models.CASCADE,
        related_name="audit_logs",
    )
    event_type = models.CharField(max_length=40, choices=AuditEventType.choices)
    before_state = models.JSONField(null=True, blank=True)
    after_state = models.JSONField(null=True, blank=True)
    session_key = models.CharField(max_length=100, blank=True, default="")
    request_id = models.CharField(max_length=100, blank=True, default="")
    timestamp = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-timestamp"]
        default_permissions = ("add", "view")

    def __str__(self) -> str:
        return f"{self.event_type} on {self.job.name} at {self.timestamp}"


class IdempotencyKey(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    key = models.CharField(max_length=255, unique=True)
    response_body = models.JSONField()
    status_code = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()

    class Meta:
        indexes = [
            models.Index(fields=["expires_at"]),
        ]
