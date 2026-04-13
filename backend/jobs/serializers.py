from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from jobs.models import Job, JobAuditLog, JobCondition, JobLifecycleStatus, JobStatus, JobStatusCategory


class JobStatusSerializer(serializers.ModelSerializer):
    class Meta:
        model = JobStatus
        fields = (
            "id",
            "job_id",
            "category",
            "status_type",
            "is_active",
            "timestamp",
            "notes",
        )
        read_only_fields = ("id", "job_id", "timestamp")


class JobAuditLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = JobAuditLog
        fields = (
            "id",
            "job_id",
            "event_type",
            "before_state",
            "after_state",
            "session_key",
            "request_id",
            "timestamp",
        )
        read_only_fields = fields


class JobListSerializer(serializers.ModelSerializer):
    active_conditions = serializers.SerializerMethodField()
    active_condition_details = serializers.SerializerMethodField()

    class Meta:
        model = Job
        fields = (
            "id",
            "name",
            "lifecycle_status",
            "version",
            "created_at",
            "updated_at",
            "active_conditions",
            "active_condition_details",
        )
        read_only_fields = fields

    @extend_schema_field(serializers.ListSerializer(child=serializers.CharField()))
    def get_active_conditions(self, obj):
        if hasattr(obj, "active_condition_statuses"):
            ac = obj.active_condition_statuses
            if isinstance(ac, list):
                return [s.status_type for s in ac]
            return list(ac.values_list("status_type", flat=True))
        return list(
            JobStatus.objects.filter(
                job=obj,
                category=JobStatusCategory.CONDITION,
                is_active=True,
            ).values_list("status_type", flat=True)
        )

    @extend_schema_field(JobStatusSerializer(many=True))
    def get_active_condition_details(self, obj):
        if hasattr(obj, "active_condition_statuses"):
            ac = obj.active_condition_statuses
            if isinstance(ac, list):
                qs = ac
            else:
                qs = ac.all()
        else:
            qs = JobStatus.objects.filter(
                job=obj,
                category=JobStatusCategory.CONDITION,
                is_active=True,
            )
        return JobStatusSerializer(qs, many=True).data


class JobDetailSerializer(JobListSerializer):
    status_history = serializers.SerializerMethodField()
    audit_log = serializers.SerializerMethodField()

    class Meta(JobListSerializer.Meta):
        fields = (
            "id",
            "name",
            "lifecycle_status",
            "version",
            "created_at",
            "updated_at",
            "active_conditions",
            "active_condition_details",
            "status_history",
            "audit_log",
        )

    @extend_schema_field(JobStatusSerializer(many=True))
    def get_status_history(self, obj):
        qs = JobStatus.objects.filter(job=obj).order_by("-timestamp")[:50]
        return JobStatusSerializer(qs, many=True).data

    @extend_schema_field(JobAuditLogSerializer(many=True))
    def get_audit_log(self, obj):
        qs = JobAuditLog.objects.filter(job=obj).order_by("-timestamp")[:50]
        return JobAuditLogSerializer(qs, many=True).data


class CreateJobSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=255, required=True)
    idempotency_key = serializers.CharField(required=True, write_only=True)

    def validate_name(self, value):
        s = value.strip()
        if not s:
            raise serializers.ValidationError("Name cannot be blank.")
        return s

    def validate_idempotency_key(self, value):
        if not value or not str(value).strip():
            raise serializers.ValidationError("idempotency_key must be a non-empty string.")
        return value


class TransitionJobSerializer(serializers.Serializer):
    to_status = serializers.ChoiceField(choices=JobLifecycleStatus.choices, required=True)
    version = serializers.IntegerField(required=True, min_value=1)
    notes = serializers.CharField(max_length=500, required=False, default="")
    idempotency_key = serializers.CharField(required=True, write_only=True)

    def validate_idempotency_key(self, value):
        if not value or not str(value).strip():
            raise serializers.ValidationError("idempotency_key must be a non-empty string.")
        return value


class AddConditionSerializer(serializers.Serializer):
    condition = serializers.ChoiceField(choices=JobCondition.choices, required=True)
    notes = serializers.CharField(max_length=500, required=False, default="")


class RemoveConditionSerializer(serializers.Serializer):
    condition = serializers.ChoiceField(choices=JobCondition.choices, required=True)


class BulkDeleteSerializer(serializers.Serializer):
    job_ids = serializers.ListField(
        child=serializers.UUIDField(),
        min_length=1,
        max_length=500,
    )


class BulkTransitionSerializer(serializers.Serializer):
    job_ids = serializers.ListField(
        child=serializers.UUIDField(),
        min_length=1,
        max_length=500,
    )
    to_status = serializers.ChoiceField(
        choices=JobLifecycleStatus.choices,
    )
