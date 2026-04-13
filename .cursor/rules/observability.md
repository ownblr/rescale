# Cursor Rule: Observability

> Reference: SPEC.md §10, §11 — every request must be traceable from nginx through
> Django to the database. Structured logging, request IDs, and the audit ledger are
> the three pillars of observability in this system.

---

## The Three Pillars

```
1. Structured Logs     — every request/response logged as JSON with request_id
2. Request ID Chain    — X-Request-ID header propagated through all layers
3. Audit Ledger        — immutable append-only record of every job mutation
```

---

## Structured Logging Format

Every log entry must be valid JSON on a single line. Never use format strings
that produce unstructured text in production code.

```python
import json
import logging

logger = logging.getLogger("jobs.requests")

# CORRECT
logger.info(json.dumps({
    "event": "request_completed",
    "request_id": request.request_id,
    "method": request.method,
    "path": request.path,
    "status_code": response.status_code,
    "duration_ms": duration_ms,
    "session_key": request.session.session_key,
}))

# WRONG — unstructured, not grep-able
logger.info(f"GET /api/jobs/ returned 200 in 12ms")
```

**Required fields in every log entry:**

| Field | Type | Source |
|-------|------|--------|
| `event` | string | Hardcoded event name |
| `request_id` | string (UUID) | `request.request_id` (set by RequestIDMiddleware) |
| `method` | string | `request.method` |
| `path` | string | `request.path` |
| `status_code` | int | `response.status_code` |
| `duration_ms` | float | Set by RequestTimingMiddleware |
| `session_key` | string \| null | `request.session.session_key` |

**Never log:**
- Request or response bodies (may contain PII or secrets)
- Authorization headers or cookies beyond session_key
- Passwords, tokens, or SECRET_KEY values

---

## Request ID Propagation

`RequestIDMiddleware` generates a UUID for every request and attaches it as:
- `request.request_id` — available to all views and services
- `X-Request-ID` response header — returned to the client

**Rules:**
- Pass `request_id` to every service function that emits an audit log entry.
- Include `request_id` in every structured log entry.
- If the client sends `X-Request-ID`, use it (allows tracing from browser to server).
- Never generate a new UUID in a service — always use the one from the request.

```python
# View passes request_id to service
def patch(self, request, pk):
    job = services.transition_job(
        job_id=pk,
        new_status=request.data["status_type"],
        version=request.data["version"],
        session_key=request.session.session_key,
        request_id=request.request_id,   # always pass this
    )
```

---

## Audit Ledger Rules

The `JobAuditLog` table is the primary observability mechanism for job mutations.
It is **append-only** and **immutable**.

**Every mutation emits exactly one audit row via `_emit_audit_log()` in services.py.**

```python
def _emit_audit_log(
    job: Job,
    event_type: str,
    session_key: str,
    request_id: str | None,
    before_state: dict,
    after_state: dict,
    metadata: dict | None = None,
) -> None:
    JobAuditLog.objects.create(
        job=job,
        event_type=event_type,
        actor_session=session_key,
        request_id=request_id,
        before_state=before_state,
        after_state=after_state,
        metadata=metadata or {},
    )
```

**State snapshot shape** (`before_state` / `after_state`):
```python
{
    "lifecycle_status": "PENDING",
    "active_conditions": ["WARNING"],
    "version": 2,
}
```

**Event types:**
| Event | Trigger |
|-------|---------|
| `JOB_CREATED` | `create_job()` |
| `LIFECYCLE_TRANSITIONED` | `transition_job()` |
| `CONDITION_ADDED` | `add_condition()` |
| `CONDITION_REMOVED` | `remove_condition()` |
| `JOB_DELETED` | `delete_job()` |

**Rules:**
- `before_state` must be captured **before** the mutation executes.
- `after_state` must be captured **after** the mutation executes.
- Never skip audit emission — even failed transitions that raise exceptions should
  not emit a log (only successful mutations are logged).
- `JobAuditLog` has `default_permissions = ("add", "view")` — no update or delete.

---

## Response Headers as Observability

Every response carries these headers set by middleware:

| Header | Set by | Value |
|--------|--------|-------|
| `X-Request-ID` | RequestIDMiddleware | UUID for this request |
| `X-Response-Time` | RequestTimingMiddleware | `"12.34ms"` |

**Rules:**
- Do NOT set these headers in views — middleware owns them.
- Do NOT read `X-Response-Time` in the frontend for business logic — it is for
  human inspection (browser DevTools, logs) only.
- Tests may assert these headers are present on responses.

---

## SSE Stream Observability

The SSE stream endpoint at `/api/jobs/<id>/stream/` polls `JobAuditLog`.
Each yielded event includes the full audit log row.

**Rules:**
- Log SSE connection open/close at DEBUG level with `request_id` and `job_id`.
- Do NOT log every polled event (too noisy — up to 2 per second per connection).
- If the SSE generator raises an unhandled exception, log at ERROR level before
  closing the stream.
- The SSE endpoint is exempt from `RateLimitMiddleware` — do not change this.

---

## Middleware Ordering

The middleware stack order is load-bearing:

```
SecurityMiddleware         # must be first
SessionMiddleware          # sessions before everything reads them
CommonMiddleware
CsrfViewMiddleware
RequestIDMiddleware        # sets request.request_id — must be before logging
RequestLoggingMiddleware   # reads request_id, logs on request/response
RequestTimingMiddleware    # sets X-Response-Time on response
RateLimitMiddleware        # reads session — must be after SessionMiddleware
```

**Rule:** Never reorder middleware without updating this file and SPEC.md §10.
The ordering is not arbitrary — changing it can silently break observability.

---

## What Good Logs Look Like

A successful job creation request produces three log lines:

```json
{"event": "request_received", "request_id": "abc-123", "method": "POST", "path": "/api/jobs/", "session_key": "xyz"}
{"event": "job_created", "request_id": "abc-123", "job_id": "def-456", "name": "Fluid Dynamics Simulation"}
{"event": "request_completed", "request_id": "abc-123", "status_code": 201, "duration_ms": 14.2}
```

A 409 conflict on a stale version:

```json
{"event": "request_received", "request_id": "ghi-789", "method": "PATCH", "path": "/api/jobs/def-456/"}
{"event": "version_conflict", "request_id": "ghi-789", "job_id": "def-456", "client_version": 1, "server_version": 3}
{"event": "request_completed", "request_id": "ghi-789", "status_code": 409, "duration_ms": 3.1}
```
