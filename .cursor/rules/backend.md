# Cursor Rule: Backend (Django)

> Reference: SPEC.md §1, §4, §5, §6, §7, §8, §9, §10, §13, §20

---

## Test-While-Building Rule

**After every code generation step, all existing tests must be run.**
No new feature is considered done until its tests pass.
No existing test may be broken by new code.
If a test breaks, fix it before proceeding.

---

## Django App Structure

**DO:**
- Put all business logic in `jobs/services.py`. Views are thin.
- Views handle HTTP concerns only: parse request, call service, return response,
  catch service exceptions and map to HTTP status codes.
- Keep models as pure data definitions and constraints. No business logic in models.
- One file per concern: `models.py`, `serializers.py`, `services.py`, `views.py`,
  `urls.py`, `mixins.py`, `exceptions.py`.

**DON'T:**
- Put ORM queries directly in views.
- Put state machine logic in models.
- Put HTTP status code decisions in services (services raise typed exceptions;
  views catch them).
- Create fat models with business methods that span multiple models.

---

## Service Layer Rules

All state changes go through `jobs/services.py`. The service layer owns:
1. State machine validation
2. `select_for_update()` + `transaction.atomic()` wrapping
3. `JobStatus` row creation and deactivation
4. `Job.lifecycle_status` update (lifecycle transitions only)
5. `JobAuditLog` entry emission after every mutation

```python
# CORRECT
def transition_job(
    job_id: str,
    new_status: str,
    version: int,
    session_key: str,
    request_id: str | None,
    notes: str = "",
) -> Job:
    with transaction.atomic():
        job = Job.objects.select_for_update().get(id=job_id)
        _validate_version(job, version)
        _validate_lifecycle_transition(job.lifecycle_status, new_status)
        _deactivate_current_lifecycle(job)
        _create_job_status(job, new_status, category="LIFECYCLE", notes=notes)
        job.lifecycle_status = new_status
        job.version += 1
        job.save(update_fields=["lifecycle_status", "version", "updated_at"])
        _emit_audit_log(job, "LIFECYCLE_TRANSITIONED", session_key, request_id, ...)
        return job

def add_condition(job_id, condition, session_key, request_id, notes="") -> Job: ...
def remove_condition(job_id, condition, session_key, request_id, notes="") -> Job: ...

# WRONG
def my_view(request, job_id):
    job = Job.objects.get(id=job_id)
    job.lifecycle_status = request.data["status_type"]
    job.save()
```

---

## Model Rules

### Job Model

- `lifecycle_status` (CharField) is a denormalized mirror of the active LIFECYCLE
  JobStatus. It is the only status field on Job. Do NOT add `current_status`.
- `lifecycle_status` is only mutated inside `transition_job()` in services.py,
  inside `transaction.atomic()`.
- Default manager filters `is_deleted=False`.
- `AllObjectsManager` exposes all rows (audit queries, admin).

### JobStatus Model

- `category` field: `LIFECYCLE` or `CONDITION`.
- `is_active` = True while the status is in effect.
- `activated_at` = `auto_now_add=True`.
- `deactivated_at` = nullable; set when `is_active` → False.
- At most one active LIFECYCLE row per job (enforced by service layer inside
  `transaction.atomic()`).
- Any number of active CONDITION rows per job simultaneously.
- Adding an already-active condition is idempotent (no duplicate, no error).
- Removing a non-active condition is idempotent.

### JobAuditLog Model

- **Immutable.** Never update or delete rows under any circumstance.
- Every mutation to a Job or its statuses emits exactly one row.
- `before_state` and `after_state` are JSON snapshots:
  `{ "lifecycle_status": str, "active_conditions": list[str], "version": int }`.
- Emit via `_emit_audit_log()` helper in services.py only; never inline in views.
- `AllObjectsManager` must be used when querying audit logs for deleted jobs.

**General model rules:**
- Always use `select_for_update()` when reading a `Job` before a transition.
- Always wrap transitions in `transaction.atomic()`.
- UUID primary keys everywhere: `default=uuid.uuid4`, `editable=False`.
- Define `__str__` on every model.
- Declare all performance indexes in `class Meta: indexes` (see SPEC §13).
- `auto_now_add=True` for `created_at`, `auto_now=True` for `updated_at`.

**DON'T:**
- Call `.save()` on a Job outside `transaction.atomic()` for status changes.
- Use integer primary keys.
- Access `job.statuses.all()` in a loop — use `prefetch_related`.
- Mutate `lifecycle_status` anywhere except `transition_job()`.
- Update or delete `JobAuditLog` rows.

---

## Idempotency Mixin (jobs/mixins.py)

Implemented as a DRF view mixin — NOT Django middleware. This gives access to
validated `request.data` and the DRF response object for caching.

```python
class IdempotencyMixin:
    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if request.method in ("POST", "PATCH"):
            if not request.headers.get("Idempotency-Key"):
                raise MissingIdempotencyKeyError()
            cached = self._get_cached_response(request)
            if cached:
                raise CachedIdempotentResponse(cached)

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        if request.method in ("POST", "PATCH") and response.status_code < 500:
            self._store_response(request, response)
        return response
```

See SPEC §8 for the complete flow.

---

## SSE Endpoint

The stream endpoint uses Django `StreamingHttpResponse` with an **async**
generator (Daphne) that polls `JobAuditLog` on a short interval (about **0.5s**):

```python
# In async get(): return StreamingHttpResponse(self._event_stream(pk), ...)
async def _event_stream(self, job_id):
    while True:
        # rows = await sync_to_async(fetch_new_audit_rows)(job_id, ...)
        # for row in rows: yield f"data: {json.dumps(...)}\\n\\n"
        await asyncio.sleep(0.5)
```

This endpoint must be exempt from rate limiting in `RateLimitMiddleware`.

---

## Serializer Rules

**DO:**
- Explicit `fields` list (never `fields = '__all__'`).
- Validate in `validate_<field>` or `validate`.
- Job serializer must include: `lifecycle_status`, `active_conditions`,
  `current_statuses` (pre-fetched active statuses in view/service).
- JobStatus history serializer must include: `category`, `is_active`,
  `activated_at`, `deactivated_at`.
- Use `read_only=True` on computed/internal fields.

**DON'T:**
- Expose `is_deleted`, `deleted_at`, `actor_session`, or internal fields.
- Perform DB queries in `to_representation` (pre-fetch upstream).

---

## Middleware Rules

Order is critical — see SPEC §10.

**DO:**
- One file per middleware class under `jobs/middleware/`.
- `JsonResponse` for all error responses (not `HttpResponse`).
- Use the error envelope format from SPEC §7.
- `RequestIDMiddleware` sets `request.request_id` before anything else reads it.
- `RateLimitMiddleware` exempts the SSE stream endpoint.

**DON'T:**
- Read `request.body` in middleware (parse in views/DRF only).
- Add business logic to middleware.

---

## Migration Rules

**DO:**
- Review every auto-generated migration before committing.
- Add performance indexes as explicit `AddIndex` operations.
- Name descriptively: `0002_job_add_lifecycle_status.py`.
- Run migrations in the `migrate` Docker service.

**DON'T:**
- Squash migrations during development.
- Edit an already-applied migration.

---

## API Rules

**DO:**
- API routes are under `/api/` (no `/v1/` segment).
- Structured error envelope on every error (SPEC §7).
- DRF `ViewSet`; register `/history/`, `/audit/`, `/stream/` with
  `@action(detail=True, ...)`.
- Return `201` for POST, `200` for PATCH, `204` for DELETE.
- Register test reset endpoint only when `settings.TESTING is True`.

**DON'T:**
- Return raw Django exceptions or tracebacks.
- Use HTTP 200 for errors.

---

## Exceptions (jobs/exceptions.py)

```python
class InvalidTransitionError(Exception): ...
class InvalidConditionError(Exception): ...
class VersionConflictError(Exception): ...
class MissingIdempotencyKeyError(Exception): ...
class CachedIdempotentResponse(Exception):
    def __init__(self, cached_data): self.cached_data = cached_data
```

Views catch these and map to HTTP status + error envelope.

---

## Naming Conventions

| Thing              | Convention           | Example                              |
|--------------------|----------------------|--------------------------------------|
| Model              | PascalCase           | `Job`, `JobStatus`, `JobAuditLog`    |
| Service function   | snake_case verb_noun | `transition_job`, `add_condition`    |
| Serializer         | PascalCase+Serializer| `JobSerializer`, `AuditLogSerializer`|
| ViewSet            | PascalCase+ViewSet   | `JobViewSet`                         |
| Middleware         | PascalCase+Middleware| `RequestIDMiddleware`                |
| Mixin              | PascalCase+Mixin     | `IdempotencyMixin`                   |
| URL names          | kebab-case           | `job-list`, `job-audit`              |
| Test method        | test_verb_noun_case  | `test_pending_to_running_ok`         |
