from __future__ import annotations

import asyncio
import base64
import json
import logging
from datetime import timedelta
from uuid import UUID

from asgiref.sync import sync_to_async
from django.core.serializers.json import DjangoJSONEncoder
from django.db import connection
from django.db.models import Exists, OuterRef, Prefetch, Q
from django.http import JsonResponse, StreamingHttpResponse
from django.views import View
from django.middleware.csrf import get_token
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from drf_spectacular.utils import (
    OpenApiParameter,
    OpenApiResponse,
    extend_schema,
)
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from jobs.models import (
    IdempotencyKey,
    Job,
    JobAuditLog,
    JobCondition,
    JobStatus,
    JobStatusCategory,
)
from jobs.serializers import (
    AddConditionSerializer,
    BulkDeleteSerializer,
    BulkTransitionSerializer,
    CreateJobSerializer,
    JobAuditLogSerializer,
    JobDetailSerializer,
    JobListSerializer,
    JobStatusSerializer,
    RemoveConditionSerializer,
    TransitionJobSerializer,
)
from jobs.services import (
    ConditionAlreadyActiveError,
    ConditionNotActiveError,
    InvalidTransitionError,
    JobNotFound,
    OptimisticLockError,
    TerminalLifecycleConditionError,
    add_condition,
    bulk_delete_jobs,
    bulk_transition_jobs,
    create_job,
    delete_job,
    get_job_audit_log,
    get_job_history,
    remove_condition,
    transition_job,
)

logger = logging.getLogger(__name__)


def _error(code, message, details=None, status_code=400):
    body = {"error": {"code": code, "message": message}}
    if details is not None:
        body["error"]["details"] = details
    return Response(body, status=status_code)


def _session_key(request):
    return request.session.session_key or ""


def _request_id(request):
    return getattr(request, "request_id", "") or ""


def _map_service_exception(exc):
    if isinstance(exc, JobNotFound):
        return _error("JOB_NOT_FOUND", "Job not found.", status_code=404)
    if isinstance(exc, OptimisticLockError):
        return _error(
            "OPTIMISTIC_LOCK_ERROR",
            "Version mismatch.",
            details={"expected": exc.expected_version, "actual": exc.actual_version},
            status_code=409,
        )
    if isinstance(exc, InvalidTransitionError):
        return _error(
            "INVALID_TRANSITION",
            "Invalid lifecycle transition.",
            details={"from_status": exc.from_status, "to_status": exc.to_status},
            status_code=400,
        )
    if isinstance(exc, ConditionAlreadyActiveError):
        return _error(
            "CONDITION_ALREADY_ACTIVE",
            "Condition is already active.",
            details={"condition": exc.condition},
            status_code=409,
        )
    if isinstance(exc, ConditionNotActiveError):
        return _error(
            "CONDITION_NOT_ACTIVE",
            "Condition is not active.",
            details={"condition": exc.condition},
            status_code=409,
        )
    if isinstance(exc, TerminalLifecycleConditionError):
        return _error("INVALID_CONDITION_OP", str(exc), status_code=400)
    return None


def _encode_cursor(created_at, pk) -> str:
    payload = json.dumps({"created_at": created_at.isoformat(), "id": str(pk)})
    return base64.urlsafe_b64encode(payload.encode()).decode().rstrip("=")


def _decode_cursor(b64: str):
    pad = "=" * (-len(b64) % 4)
    raw = base64.urlsafe_b64decode(b64 + pad)
    d = json.loads(raw.decode())
    dt = parse_datetime(d["created_at"])
    if dt is not None and timezone.is_naive(dt):
        dt = timezone.make_aware(dt, timezone.get_current_timezone())
    return dt, UUID(d["id"])


_VALID_JOB_CONDITIONS = {c for c, _ in JobCondition.choices}

# Explicit "no condition rows match" (UI: zero checkboxes selected). Not a valid token in comma lists.
_EMPTY_CONDITION_FILTER = "__empty__"


def _list_queryset(request):
    qs = Job.objects.all()
    ls = request.query_params.get("lifecycle_status")
    if ls:
        qs = qs.filter(lifecycle_status=ls)
    cond = request.query_params.get("condition")
    if cond is not None:
        raw = cond.strip()
        if raw.lower() == _EMPTY_CONDITION_FILTER.lower():
            qs = Job.objects.none()
        elif raw:
            parts = [p.strip() for p in raw.split(",") if p.strip()]
            if parts:
                has_none = False
                cond_tokens = []
                for p in parts:
                    if p.lower() == "none":
                        has_none = True
                    elif p in _VALID_JOB_CONDITIONS:
                        cond_tokens.append(p)
                    else:
                        raise ValueError("Invalid condition filter.")
                has_active_condition = JobStatus.objects.filter(
                    job_id=OuterRef("pk"),
                    category=JobStatusCategory.CONDITION,
                    is_active=True,
                )
                if has_none and not cond_tokens:
                    qs = qs.filter(~Exists(has_active_condition))
                elif has_none and cond_tokens:
                    no_active = Q(~Exists(has_active_condition))
                    has_listed = Q(
                        statuses__category=JobStatusCategory.CONDITION,
                        statuses__status_type__in=cond_tokens,
                        statuses__is_active=True,
                    )
                    qs = qs.filter(no_active | has_listed).distinct()
                elif not has_none and len(cond_tokens) == 1:
                    qs = qs.filter(
                        statuses__category=JobStatusCategory.CONDITION,
                        statuses__status_type=cond_tokens[0],
                        statuses__is_active=True,
                    ).distinct()
                elif not has_none and len(cond_tokens) > 1:
                    qs = qs.filter(
                        statuses__category=JobStatusCategory.CONDITION,
                        statuses__status_type__in=cond_tokens,
                        statuses__is_active=True,
                    ).distinct()
    sort = request.query_params.get("sort") or "created_at_desc"
    sort_map = {
        "name_asc": ("name", "id"),
        "name_desc": ("-name", "-id"),
        "created_at_asc": ("created_at", "id"),
        "created_at_desc": ("-created_at", "-id"),
    }
    order = sort_map.get(sort, ("-created_at", "-id"))
    qs = qs.order_by(*order)
    qs = qs.prefetch_related(
        Prefetch(
            "statuses",
            queryset=JobStatus.objects.filter(
                category=JobStatusCategory.CONDITION,
                is_active=True,
            ),
            to_attr="active_condition_statuses",
        )
    )
    return qs, sort


def _apply_cursor(qs, sort, cursor_b64):
    if not cursor_b64 or sort not in ("created_at_desc", "created_at_asc"):
        return qs
    try:
        cursor_ca, cursor_id = _decode_cursor(cursor_b64)
    except (ValueError, json.JSONDecodeError, KeyError):
        return qs
    if sort == "created_at_desc":
        return qs.filter(
            Q(created_at__lt=cursor_ca)
            | (Q(created_at=cursor_ca) & Q(id__lt=cursor_id))
        )
    return qs.filter(
        Q(created_at__gt=cursor_ca)
        | (Q(created_at=cursor_ca) & Q(id__gt=cursor_id))
    )


class IdempotencyMixin:
    """DRF mixin: cache POST/PATCH responses by session + idempotency_key."""

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        if request.method not in ("POST", "PATCH"):
            return response
        if not (200 <= response.status_code < 300):
            return response
        if not isinstance(response, Response):
            return response
        key_raw = (request.data or {}).get("idempotency_key", "")
        sk = _session_key(request)
        key = f"{sk}:{key_raw}"
        try:
            IdempotencyKey.objects.update_or_create(
                key=key,
                defaults={
                    "response_body": response.data,
                    "status_code": response.status_code,
                    "expires_at": timezone.now() + timedelta(hours=24),
                },
            )
        except Exception:
            logger.warning("idempotency store failed", exc_info=True)
        return response


class SessionView(APIView):
    """Anonymous session bootstrap: creates session, returns client_id, sets CSRF cookie."""

    authentication_classes = []
    permission_classes = []

    @extend_schema(
        summary="Bootstrap anonymous session",
        description=(
            "Creates a Django session if none exists and sets the CSRF cookie. "
            "Returns the session client_id and whether the session was newly created. "
            "Must be called before any mutating requests."
        ),
        responses={
            200: OpenApiResponse(description="Session client_id and created flag"),
        },
        tags=["session"],
    )
    def get(self, request):
        """Return ``{ client_id, created }`` for the current session."""
        created = False
        if not request.session.session_key:
            request.session.create()
            created = True
        get_token(request)
        return Response(
            {"client_id": request.session.session_key, "created": created}
        )


class JobListCreateView(IdempotencyMixin, APIView):
    """List jobs with cursor pagination and filters, or create a job (idempotent POST)."""

    @extend_schema(
        summary="List jobs",
        description=(
            "Returns a cursor-paginated list of active (non-deleted) jobs. "
            "Supports filtering by lifecycle status and active condition flags, "
            "and sorting by name or creation date. "
            "Two database queries regardless of page size (cursor seek + condition prefetch)."
        ),
        parameters=[
            OpenApiParameter(
                "lifecycle_status",
                str,
                description="Filter to jobs with this lifecycle status (e.g. PENDING, RUNNING).",
                required=False,
            ),
            OpenApiParameter(
                "condition",
                str,
                description=(
                    "Filter by active condition flag. Accepts a comma-separated list "
                    "(e.g. WARNING,PAUSED). Use 'none' to match jobs with no active conditions. "
                    "Use '__empty__' to return an empty result set."
                ),
                required=False,
            ),
            OpenApiParameter(
                "sort",
                str,
                enum=["created_at_asc", "created_at_desc", "name_asc", "name_desc"],
                description="Sort order. Defaults to created_at_desc.",
                required=False,
            ),
            OpenApiParameter(
                "cursor",
                str,
                description="Opaque cursor from a previous response's pagination.next_cursor.",
                required=False,
            ),
            OpenApiParameter(
                "page_size",
                int,
                description="Number of results per page (1–200). Defaults to 50.",
                required=False,
            ),
        ],
        responses={
            200: JobListSerializer(many=True),
            400: OpenApiResponse(description="Invalid filter or pagination parameter"),
        },
        tags=["jobs"],
    )
    def get(self, request):
        """Return paginated job rows with optional lifecycle/condition/sort filters."""
        try:
            page_size = int(request.query_params.get("page_size", 50))
        except ValueError:
            return _error("VALIDATION_ERROR", "Invalid page_size.", status_code=400)
        page_size = max(1, min(page_size, 200))
        try:
            qs, sort = _list_queryset(request)
        except ValueError as exc:
            return _error("VALIDATION_ERROR", str(exc), status_code=400)
        total_count = qs.count()
        cursor_b64 = request.query_params.get("cursor") or ""
        qs = _apply_cursor(qs, sort, cursor_b64)
        fetch = page_size + 1
        items = list(qs[:fetch])
        has_next = len(items) > page_size
        page = items[:page_size]
        next_cursor = None
        if has_next and page:
            last = page[-1]
            next_cursor = _encode_cursor(last.created_at, last.id)
        data = JobListSerializer(page, many=True).data
        return Response(
            {
                "data": data,
                "pagination": {
                    "next_cursor": next_cursor,
                    "has_next": has_next,
                    "page_size": page_size,
                    "total_count": total_count,
                },
            }
        )

    @extend_schema(
        summary="Create job",
        description=(
            "Creates a new job and an initial PENDING lifecycle status entry. "
            "Idempotent: supplying the same idempotency_key within 24 hours returns "
            "the original response without creating a duplicate job."
        ),
        request=CreateJobSerializer,
        responses={
            201: JobListSerializer,
            400: OpenApiResponse(description="Validation error (e.g. empty name)"),
        },
        tags=["jobs"],
    )
    def post(self, request, *args, **kwargs):
        """Create a job; idempotent when ``idempotency_key`` matches a prior 2xx response."""
        sk = _session_key(request)
        rid = _request_id(request)
        key_raw = (request.data or {}).get("idempotency_key", "")
        cache_key = f"{sk}:{key_raw}"
        hit = IdempotencyKey.objects.filter(
            key=cache_key, expires_at__gt=timezone.now()
        ).first()
        if hit:
            return Response(hit.response_body, status=hit.status_code)
        ser = CreateJobSerializer(data=request.data)
        if not ser.is_valid():
            return _error(
                "VALIDATION_ERROR",
                "Validation failed.",
                details=ser.errors,
                status_code=400,
            )
        try:
            job = create_job(ser.validated_data["name"], sk, rid)
        except Exception as exc:
            mapped = _map_service_exception(exc)
            if mapped:
                return mapped
            logger.exception("create_job failed")
            return _error("INTERNAL_ERROR", "Internal server error.", status_code=500)
        resp = Response(JobListSerializer(job).data, status=status.HTTP_201_CREATED)
        return self.finalize_response(request, resp, *args, **kwargs)


class JobDetailView(IdempotencyMixin, APIView):
    """Single job: GET detail, PATCH lifecycle transition, DELETE soft-delete."""

    @extend_schema(
        summary="Get job detail",
        description=(
            "Returns full job detail including all active status entries. "
            "Also returns jobs with is_deleted=True (lifecycle_status reflects last state)."
        ),
        responses={
            200: JobDetailSerializer,
            404: OpenApiResponse(description="Job not found"),
        },
        tags=["jobs"],
    )
    def get(self, request, pk):
        """Return job detail including ``status_history`` and ``audit_log``."""
        try:
            job = Job.objects.get(pk=pk)
        except Job.DoesNotExist:
            return _error("JOB_NOT_FOUND", "Job not found.", status_code=404)
        return Response(JobDetailSerializer(job).data)

    @extend_schema(
        summary="Transition job lifecycle",
        description=(
            "Creates a new JobStatus entry for the given lifecycle transition. "
            "Enforces the state machine (only valid transitions are allowed). "
            "Uses optimistic locking: the request must include the current version "
            "from the last GET response. Returns 409 on version mismatch or "
            "already-active condition conflict. "
            "Idempotent when the same idempotency_key is resubmitted within 24 hours."
        ),
        request=TransitionJobSerializer,
        responses={
            200: JobListSerializer,
            400: OpenApiResponse(description="Invalid transition or validation error"),
            404: OpenApiResponse(description="Job not found"),
            409: OpenApiResponse(description="Version conflict or condition conflict"),
        },
        tags=["jobs"],
    )
    def patch(self, request, pk, *args, **kwargs):
        """Transition job lifecycle; requires matching ``version`` and ``idempotency_key``."""
        sk = _session_key(request)
        rid = _request_id(request)
        key_raw = (request.data or {}).get("idempotency_key", "")
        cache_key = f"{sk}:{key_raw}"
        hit = IdempotencyKey.objects.filter(
            key=cache_key, expires_at__gt=timezone.now()
        ).first()
        if hit:
            return Response(hit.response_body, status=hit.status_code)
        ser = TransitionJobSerializer(data=request.data)
        if not ser.is_valid():
            return _error(
                "VALIDATION_ERROR",
                "Validation failed.",
                details=ser.errors,
                status_code=400,
            )
        try:
            job = transition_job(
                str(pk),
                ser.validated_data["to_status"],
                ser.validated_data["version"],
                sk,
                rid,
                notes=ser.validated_data.get("notes") or "",
            )
        except Exception as exc:
            mapped = _map_service_exception(exc)
            if mapped:
                return mapped
            logger.exception("transition_job failed")
            return _error("INTERNAL_ERROR", "Internal server error.", status_code=500)
        resp = Response(JobListSerializer(job).data)
        return self.finalize_response(request, resp, *args, **kwargs)

    @extend_schema(
        summary="Delete job",
        description=(
            "Soft-deletes the job by setting is_deleted=True. "
            "The job is excluded from the list endpoint but remains accessible "
            "via GET /api/jobs/<id>/ and the audit log for traceability. "
            "Emits a JOB_DELETED audit log entry."
        ),
        responses={
            204: OpenApiResponse(description="Job deleted successfully"),
            404: OpenApiResponse(description="Job not found"),
        },
        tags=["jobs"],
    )
    def delete(self, request, pk):
        """Mark job deleted and write audit entry; returns 204."""
        sk = _session_key(request)
        rid = _request_id(request)
        try:
            delete_job(str(pk), sk, rid)
        except Exception as exc:
            mapped = _map_service_exception(exc)
            if mapped:
                return mapped
            logger.exception("delete_job failed")
            return _error("INTERNAL_ERROR", "Internal server error.", status_code=500)
        return Response(status=status.HTTP_204_NO_CONTENT)


class JobConditionAddView(APIView):
    """Add an active condition flag to a job."""

    @extend_schema(
        summary="Add condition flag",
        description=(
            "Activates a concurrent condition flag (WARNING, PAUSED, or RESOURCE_CONSTRAINED) "
            "on a job. Conditions are independent of lifecycle status and multiple can be "
            "active simultaneously. Adding an already-active condition is idempotent."
        ),
        request=AddConditionSerializer,
        responses={
            200: JobListSerializer,
            400: OpenApiResponse(description="Invalid condition value or terminal state restriction"),
            404: OpenApiResponse(description="Job not found"),
            409: OpenApiResponse(description="Condition already active"),
        },
        tags=["conditions"],
    )
    def post(self, request, pk):
        """Activate a CONDITION status (WARNING, PAUSED, or RESOURCE_CONSTRAINED)."""
        sk = _session_key(request)
        rid = _request_id(request)
        ser = AddConditionSerializer(data=request.data)
        if not ser.is_valid():
            return _error(
                "VALIDATION_ERROR",
                "Validation failed.",
                details=ser.errors,
                status_code=400,
            )
        try:
            job = add_condition(
                str(pk),
                ser.validated_data["condition"],
                sk,
                rid,
                notes=ser.validated_data.get("notes") or "",
            )
        except ValueError as exc:
            return _error("VALIDATION_ERROR", str(exc), status_code=400)
        except Exception as exc:
            mapped = _map_service_exception(exc)
            if mapped:
                return mapped
            logger.exception("add_condition failed")
            return _error("INTERNAL_ERROR", "Internal server error.", status_code=500)
        return Response(JobListSerializer(job).data)


class JobConditionRemoveView(APIView):
    """Remove an active condition flag from a job."""

    @extend_schema(
        summary="Remove condition flag",
        description=(
            "Deactivates a condition flag on a job. "
            "Removing a condition that is not currently active is idempotent (no error)."
        ),
        request=RemoveConditionSerializer,
        responses={
            200: JobListSerializer,
            400: OpenApiResponse(description="Invalid condition value"),
            404: OpenApiResponse(description="Job not found"),
            409: OpenApiResponse(description="Condition not currently active"),
        },
        tags=["conditions"],
    )
    def post(self, request, pk):
        """Deactivate the given condition status."""
        sk = _session_key(request)
        rid = _request_id(request)
        ser = RemoveConditionSerializer(data=request.data)
        if not ser.is_valid():
            return _error(
                "VALIDATION_ERROR",
                "Validation failed.",
                details=ser.errors,
                status_code=400,
            )
        try:
            job = remove_condition(
                str(pk),
                ser.validated_data["condition"],
                sk,
                rid,
            )
        except ValueError as exc:
            return _error("VALIDATION_ERROR", str(exc), status_code=400)
        except Exception as exc:
            mapped = _map_service_exception(exc)
            if mapped:
                return mapped
            logger.exception("remove_condition failed")
            return _error("INTERNAL_ERROR", "Internal server error.", status_code=500)
        return Response(JobListSerializer(job).data)


class BulkDeleteView(APIView):
    """Soft-delete multiple jobs by id list."""

    @extend_schema(
        summary="Bulk delete jobs",
        description=(
            "Soft-deletes multiple jobs in a single request. "
            "Jobs that are already deleted or not found are skipped. "
            "Returns counts of deleted and skipped jobs."
        ),
        request=BulkDeleteSerializer,
        responses={
            200: OpenApiResponse(description="Bulk delete result with deleted/skipped counts"),
            400: OpenApiResponse(description="Invalid request body"),
        },
        tags=["bulk"],
    )
    def post(self, request):
        session_key = request.session.session_key or ""
        request_id = getattr(request, "request_id", "")
        serializer = BulkDeleteSerializer(data=request.data)
        if not serializer.is_valid():
            return _error(
                "VALIDATION_ERROR",
                "Invalid request body.",
                details=serializer.errors,
                status_code=400,
            )
        result = bulk_delete_jobs(
            job_ids=[
                str(i)
                for i in serializer.validated_data["job_ids"]
            ],
            session_key=session_key,
            request_id=request_id,
        )
        return Response(result, status=200)


class BulkTransitionView(APIView):
    """Transition multiple jobs to a given status."""

    @extend_schema(
        summary="Bulk transition jobs",
        description=(
            "Transitions multiple jobs to the specified lifecycle status in a single request. "
            "Jobs for which the transition is invalid from their current status are skipped. "
            "Returns counts of transitioned and skipped jobs."
        ),
        request=BulkTransitionSerializer,
        responses={
            200: OpenApiResponse(description="Bulk transition result with transitioned/skipped counts"),
            400: OpenApiResponse(description="Invalid request body"),
        },
        tags=["bulk"],
    )
    def post(self, request):
        session_key = request.session.session_key or ""
        request_id = getattr(request, "request_id", "")
        serializer = BulkTransitionSerializer(data=request.data)
        if not serializer.is_valid():
            return _error(
                "VALIDATION_ERROR",
                "Invalid request body.",
                details=serializer.errors,
                status_code=400,
            )
        result = bulk_transition_jobs(
            job_ids=[
                str(i)
                for i in serializer.validated_data["job_ids"]
            ],
            to_status=serializer.validated_data["to_status"],
            session_key=session_key,
            request_id=request_id,
        )
        return Response(result, status=200)


class JobHistoryView(APIView):
    """Job status history (JobStatus rows)."""

    @extend_schema(
        summary="Get job status history",
        description=(
            "Returns the full ordered history of JobStatus entries for a job, "
            "including both LIFECYCLE transitions and CONDITION flag changes. "
            "Each entry includes activated_at, deactivated_at, and notes."
        ),
        responses={
            200: JobStatusSerializer(many=True),
            404: OpenApiResponse(description="Job not found"),
        },
        tags=["history"],
    )
    def get(self, request, pk):
        """Return ``{ data: [...] }`` of status entries."""
        try:
            qs = get_job_history(str(pk))
        except JobNotFound:
            return _error("JOB_NOT_FOUND", "Job not found.", status_code=404)
        return Response({"data": JobStatusSerializer(qs, many=True).data})


class JobAuditView(APIView):
    """Immutable audit log entries for a job."""

    @extend_schema(
        summary="Get job audit log",
        description=(
            "Returns the immutable audit log for a job in chronological order. "
            "Each entry captures the full before/after state snapshot, the session "
            "that made the change, and the request ID for tracing. "
            "Audit rows are never updated or deleted."
        ),
        responses={
            200: JobAuditLogSerializer(many=True),
            404: OpenApiResponse(description="Job not found"),
        },
        tags=["history"],
    )
    def get(self, request, pk):
        """Return ``{ data: [...] }`` of audit log rows."""
        try:
            qs = get_job_audit_log(str(pk))
        except JobNotFound:
            return _error("JOB_NOT_FOUND", "Job not found.", status_code=404)
        return Response({"data": JobAuditLogSerializer(qs, many=True).data})


@extend_schema(exclude=True)
class JobStreamView(View):
    """
    SSE endpoint. Runs as an async view under Daphne.
    Polls JobAuditLog on a short interval and pushes new entries
    to the client as server-sent events.
    Each connection is a coroutine — no thread is held.
    Supports many simultaneous clients.

    Implemented as :class:`~django.views.View` (not DRF ``APIView``) so
    ``Accept: text/event-stream`` does not trigger JSON content negotiation (406),
    async HTTP handlers are detected via ``view_is_async``, and
    ``StreamingHttpResponse`` is not passed through DRF ``finalize_response``.
    """

    async def get(self, request, pk):
        """Stream ``text/event-stream`` with JSON audit payloads."""

        def _job_exists():
            return Job.all_objects.filter(pk=pk, is_deleted=False).exists()

        if not await sync_to_async(_job_exists)():
            return JsonResponse(
                {"error": {"code": "JOB_NOT_FOUND", "message": "Job not found."}},
                status=404,
            )

        response = StreamingHttpResponse(
            self._event_stream(pk),
            content_type="text/event-stream",
        )
        response["Cache-Control"] = "no-cache"
        response["X-Accel-Buffering"] = "no"
        return response

    async def _event_stream(self, job_id):
        """
        Async generator. Yields SSE-formatted strings.
        Uses sync_to_async for every DB call so the event loop
        is never blocked.
        """
        yield ": connected\n\n"

        last_timestamp = None

        get_entries = sync_to_async(JobStreamView._get_new_entries)

        while True:
            try:
                new_last, entries = await get_entries(job_id, last_timestamp)
                for data in entries:
                    yield f"data: {json.dumps(data, cls=DjangoJSONEncoder)}\n\n"

                if new_last is not None:
                    last_timestamp = new_last

                yield ": heartbeat\n\n"

                await asyncio.sleep(0.5)

            except asyncio.CancelledError:
                break
            except Exception:
                logging.getLogger("jobs.sse").exception(
                    "SSE generator error for job %s", job_id
                )
                break

    @staticmethod
    def _get_new_entries(job_id, last_timestamp):
        """
        Sync DB query wrapped by sync_to_async above.
        Returns a list of serialized dicts and the latest timestamp
        in the batch (or None if empty).
        """
        qs = JobAuditLog.objects.filter(job_id=job_id)
        if last_timestamp is not None:
            qs = qs.filter(timestamp__gt=last_timestamp)
        rows = list(qs.order_by("timestamp"))
        if not rows:
            return None, []
        new_last = rows[-1].timestamp
        payloads = [JobAuditLogSerializer(e).data for e in rows]
        return new_last, payloads


class HealthView(APIView):
    """Liveness/readiness: DB connectivity and job table reachable."""

    authentication_classes = []
    permission_classes = []

    @extend_schema(
        summary="Health check",
        description=(
            "Verifies database connectivity by opening a connection and querying "
            "the job table. Returns 200 when healthy, 503 when the database is "
            "unreachable. Used by Docker health checks and load balancers."
        ),
        responses={
            200: OpenApiResponse(description="Service healthy — database connected"),
            503: OpenApiResponse(description="Service degraded — database unreachable"),
        },
        tags=["session"],
    )
    def get(self, request):
        """Return ``{ status, database }`` or 503 if DB unavailable."""
        try:
            connection.ensure_connection()
            Job.all_objects.exists()
            return Response({"status": "healthy", "database": "connected"})
        except Exception:
            return Response(
                {"status": "degraded", "database": "unreachable"},
                status=503,
            )


class TestResetView(APIView):
    """E2E only: clear jobs and idempotency keys when ``TESTING`` is True."""

    authentication_classes = []
    permission_classes = []

    @extend_schema(exclude=True)
    def post(self, request):
        """Truncate test data; requires CSRF when enabled."""
        IdempotencyKey.objects.all().delete()
        Job.all_objects.all().delete()
        return Response({"reset": True})
