# Job Management Dashboard — Project Specification

> **This document is the single source of truth for the entire project.**
> Every architectural decision, data model, API contract, and behavioral rule
> is defined here. If something is not covered here, it has not been decided yet —
> add it to this document before writing code.

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Tech Stack](#2-tech-stack)
3. [Pinned Dependency Versions](#3-pinned-dependency-versions)
4. [Data Models](#4-data-models)
5. [State Machine](#5-state-machine)
6. [API Endpoints](#6-api-endpoints)
7. [Request / Response Shapes](#7-request--response-shapes)
8. [Idempotency](#8-idempotency)
9. [Race Condition Handling](#9-race-condition-handling)
10. [Middleware Stack](#10-middleware-stack)
11. [Frontend Architecture](#11-frontend-architecture)
12. [Session Auth + CSRF Pattern](#12-session-auth--csrf-pattern)
13. [Performance Strategy](#13-performance-strategy)
14. [Docker Architecture](#14-docker-architecture)
15. [Makefile Commands](#15-makefile-commands)
16. [Environment Variables](#16-environment-variables)
17. [Testing Strategy](#17-testing-strategy)
18. [Stretch Goals](#18-stretch-goals)
19. [Performance Considerations (README pre-write)](#19-performance-considerations-readme-pre-write)
20. [Architectural Decisions Log](#20-architectural-decisions-log)

---

## 1. Project Overview

**What we are building:** A Job Management Dashboard that allows users to view,
create, and manage the lifecycle of computational jobs. Jobs transition through a
defined lifecycle state machine (PENDING → RUNNING → COMPLETED / FAILED /
CANCELLED) and can simultaneously hold any number of independent condition flags
(WARNING, PAUSED, RESOURCE_CONSTRAINED). Every change to every job is recorded in
an immutable audit ledger. Users can watch a specific job's event stream in
real-time, retry failed jobs, requeue cancelled jobs, and inspect the complete
audit history.

**Why:** Rescale manages complex computational workloads. A real HPC job has a
lifecycle phase (is it running or complete?) and concurrent operational conditions
(is memory under pressure? is it waiting for a node?). These are independent axes
of state. This dashboard models both correctly rather than collapsing them into a
single status string.

**Guiding principles:**
- Correctness: the state machine is enforced server-side; audit log is immutable.
- Honesty: a job's true state is a *set* of active conditions, not a single string.
- Performance at scale: design as if there are millions of jobs in the database.
- No shared global state between browser sessions: session-based anonymous auth.
- The entire stack starts with `make test` and no host dependencies beyond
  `make`, `docker`, `docker compose v2`, and `bash`.

---

## 2. Tech Stack

| Layer           | Technology                                      |
|-----------------|-------------------------------------------------|
| Backend         | Django 5.0.4, Django REST Framework 3.15.1, Daphne 4.1.2 (SSE) |
| Database        | PostgreSQL 16                                   |
| Config          | python-decouple (env var management)            |
| Frontend        | React 18, TypeScript 5, Vite                    |
| Server state    | TanStack Query v5                               |
| Virtualizing    | TanStack Virtual v3                             |
| Validation      | Zod v3                                          |
| HTTP client     | axios                                           |
| Real-time       | Server-Sent Events (SSE) via browser EventSource|
| Routing         | `react-router-dom` only at `main.tsx` for `/` vs `/jobs/:id` standalone page; main dashboard layout unchanged |
| Styling         | Tailwind CSS v3                                 |
| E2E Testing     | Playwright                                      |
| Containers      | Docker, docker-compose v2                       |
| Reverse proxy   | nginx (inside frontend container)               |
| Task runner     | GNU Make                                        |

---

## 3. Pinned Dependency Versions

### Backend (requirements.txt)

```
Django==5.0.4
djangorestframework==3.15.1
psycopg2-binary==2.9.9
python-decouple==3.8
gunicorn==21.2.0
daphne==4.1.2
```

### Frontend (package.json)

```json
{
  "dependencies": {
    "react": "18.3.1",
    "react-dom": "18.3.1",
    "react-router-dom": "6.23.1",
    "@tanstack/react-query": "5.40.0",
    "@tanstack/react-virtual": "3.5.0",
    "axios": "1.7.2",
    "zod": "3.23.8"
  },
  "devDependencies": {
    "@testing-library/jest-dom": "6.4.6",
    "@testing-library/react": "14.3.1",
    "@testing-library/user-event": "14.5.2",
    "@types/react": "18.3.3",
    "@types/react-dom": "18.3.0",
    "@vitejs/plugin-react": "4.3.1",
    "@vitest/ui": "1.6.0",
    "autoprefixer": "10.4.19",
    "jsdom": "24.1.0",
    "postcss": "8.4.38",
    "tailwindcss": "3.4.4",
    "typescript": "5.4.5",
    "vite": "5.3.1",
    "vitest": "1.6.0"
  }
}
```

### E2E (e2e/package.json)

```json
{
  "devDependencies": {
    "@playwright/test": "1.44.1"
  }
}
```

---

## 4. Data Models

### 4.1 The Multi-Condition Model

A computational job has **two independent axes of state**:

1. **Lifecycle status** — where is the job in its execution lifecycle?
   Exactly one lifecycle status is active at any given time. It follows the
   state machine defined in §5.
   Values: `PENDING`, `RUNNING`, `COMPLETED`, `FAILED`, `CANCELLED`.

2. **Conditions** — what operational flags are currently raised?
   Zero or more conditions may be active simultaneously. They do not follow
   the lifecycle state machine; they are added and removed independently, except
   that **new** conditions cannot be added while the job is in a terminal lifecycle
   phase (`COMPLETED`, `FAILED`, `CANCELLED`).
   Values: `WARNING`, `PAUSED`, `RESOURCE_CONSTRAINED`.

This mirrors how production job schedulers (Kubernetes, Argo, AWS Batch) model
job state — a phase plus a set of conditions — rather than collapsing everything
into a single enumerated string.

### 4.2 Job

| Field              | Type                 | Notes                                                                  |
|--------------------|----------------------|------------------------------------------------------------------------|
| id                 | UUID (primary key)   | `default=uuid.uuid4`, not editable                                     |
| name               | CharField(255)       | Required, non-empty                                                    |
| lifecycle_status   | CharField(20)        | Denormalized: mirrors the active LIFECYCLE JobStatus.status_type.      |
|                    |                      | Updated atomically inside `transition_job()` only.                     |
|                    |                      | Never written outside `transaction.atomic()`.                          |
| version            | PositiveIntegerField | Starts at 1. Incremented on every lifecycle transition. Used for       |
|                    |                      | optimistic locking. Condition changes do not increment version.        |
| created_at         | DateTimeField        | `auto_now_add=True`                                                    |
| updated_at         | DateTimeField        | `auto_now=True`                                                        |
| is_deleted         | BooleanField         | Soft delete flag, default `False`                                      |
| deleted_at         | DateTimeField        | Nullable; set when `is_deleted` becomes `True`                         |

**Why keep `lifecycle_status` at all?**
Without it, every list query would need a subquery or JOIN against `JobStatus`
to find the current lifecycle for each of the 50 jobs on a page. With millions
of jobs this is expensive. The denormalization is deliberate (see §13, §19).

**Model-level constraints:**
- Default manager filters `is_deleted=False`.
- `AllObjectsManager` exposes all rows (needed for audit queries and admin).
- `lifecycle_status` is only mutated inside `transition_job()` in `services.py`.

### 4.3 JobStatus

One row per status event. A job's complete state at any moment is:
- Its one active LIFECYCLE row (`is_active=True`, `category=LIFECYCLE`)
- Plus all active CONDITION rows (`is_active=True`, `category=CONDITION`)

| Field          | Type              | Notes                                                              |
|----------------|-------------------|--------------------------------------------------------------------|
| id             | UUID (primary key)| `default=uuid.uuid4`                                               |
| job            | ForeignKey(Job)   | `on_delete=CASCADE`, `related_name='statuses'`                     |
| status_type    | CharField(30)     | See §5 for full list of lifecycle and condition values             |
| category       | CharField(10)     | `LIFECYCLE` or `CONDITION`                                         |
| is_active      | BooleanField      | `True` while this status is in effect                              |
| notes          | TextField         | Optional; blank=True                                               |
| activated_at   | DateTimeField     | `auto_now_add=True` — when this status became active               |
| deactivated_at | DateTimeField     | Nullable; set when `is_active` changes to `False`                  |

**Lifecycle rules:**
- At most one LIFECYCLE row per job may have `is_active=True` at any time.
  Enforced at the service layer inside an atomic transaction.
- Transitioning deactivates the current lifecycle row and creates a new one.
- Terminal states (COMPLETED) cannot be deactivated.

**Condition rules:**
- Any number of CONDITION rows may be active simultaneously.
- Adding an already-active condition is idempotent (no duplicate row, no error).
- Removing a non-active condition is idempotent.
- Adding a **new** condition is rejected when `lifecycle_status` is `COMPLETED`,
  `FAILED`, or `CANCELLED` (`400` with code `INVALID_CONDITION_OP`). Existing
  active condition rows are unchanged by lifecycle transitions until removed.

**Indexes:**
- `(job_id, activated_at DESC)` — history queries.
- `(job_id, is_active, category)` — fetch current conditions.

### 4.4 JobAuditLog

Immutable append-only ledger. Every mutation to a Job or its statuses produces
exactly one `JobAuditLog` entry. Nothing is ever updated or deleted from this
table. It is the canonical source of truth for "what happened and when."

| Field          | Type              | Notes                                                              |
|----------------|-------------------|--------------------------------------------------------------------|
| id             | UUID (primary key)| `default=uuid.uuid4`                                               |
| job            | ForeignKey(Job)   | `on_delete=CASCADE`, `related_name='audit_log'`                    |
| event_type     | CharField(40)     | See EventType choices below                                        |
| actor_session  | CharField(40)     | Django session key of the actor                                    |
| request_id     | UUIDField         | Nullable; from `X-Request-ID`                                      |
| before_state   | JSONField         | Snapshot of relevant state before the change (nullable)            |
| after_state    | JSONField         | Snapshot of relevant state after the change                        |
| metadata       | JSONField         | Extra context: idempotency key used, etc.                          |
| created_at     | DateTimeField     | `auto_now_add=True`                                                |

**EventType choices:**

| Value                      | When emitted                                      |
|----------------------------|---------------------------------------------------|
| `JOB_CREATED`              | POST /api/jobs/ succeeds                       |
| `JOB_DELETED`              | DELETE soft-deletes the job                       |
| `LIFECYCLE_TRANSITIONED`   | PATCH action=transition succeeds                  |
| `CONDITION_ADDED`          | PATCH action=add_condition succeeds               |
| `CONDITION_REMOVED`        | PATCH action=remove_condition succeeds            |

**`before_state` / `after_state` shape:**
```json
{
  "lifecycle_status": "PENDING",
  "active_conditions": ["WARNING"],
  "version": 2
}
```

**Index:** `(job_id, created_at DESC)` — for streaming new events.

**SSE integration:** The SSE stream endpoint (§6.5) polls this table for entries
newer than the client's last-seen event ID.

### 4.5 IdempotencyKey

| Field         | Type              | Notes                                                      |
|---------------|-------------------|------------------------------------------------------------|
| id            | UUID (primary key)| `default=uuid.uuid4`                                       |
| key           | CharField(255)    | Unique. Format: `{session_key}:{client_provided_key}`      |
| session_key   | CharField(40)     | Django session key                                         |
| response_body | TextField         | JSON-serialized response body                              |
| status_code   | IntegerField      | HTTP status code of the cached response                    |
| created_at    | DateTimeField     | `auto_now_add=True`                                        |
| expires_at    | DateTimeField     | `created_at + 24 hours`                                    |

**Indexes:** `key` (unique), `expires_at` (for cleanup).

### 4.6 Session-Based Auth

No user accounts. Django's built-in session framework. A session is created on
first `GET /api/session/`. All scoping (idempotency, rate limiting, audit log
actor) uses the Django session key.

---

## 5. State Machine

### 5.1 Lifecycle Statuses (Mutually Exclusive)

```
                    ┌─────────┐
         ┌──────────│ PENDING │──────────┐
         │          └────┬────┘          │
         │               │               │
    (requeue)       (start)         (cancel)
         │               │               │
         │          ┌────▼────┐          │
         │  ┌───────│ RUNNING │──────┐   │
         │  │       └─────────┘      │   │
         │  │                        │   │
      (retry) (fail)  (complete) (cancel) │
         │  │    │        │         │   │
    ┌────┴──┴─┐  │  ┌─────▼──────┐  │   │
    │ FAILED  │  │  │ COMPLETED  │  │   │
    └─────────┘  │  │ (terminal) │  │   │
                 │  └────────────┘  │   │
            ┌────▼──────────────────▼───▼─┐
            │         CANCELLED            │
            └─────────────────────────────┘
```

**Valid lifecycle transitions:**

| From      | To        | Notes                          |
|-----------|-----------|--------------------------------|
| PENDING   | RUNNING   | Job begins execution           |
| PENDING   | CANCELLED | Cancelled before starting      |
| RUNNING   | COMPLETED | Job finishes successfully      |
| RUNNING   | FAILED    | Job encounters an error        |
| RUNNING   | CANCELLED | Job cancelled mid-execution    |
| FAILED    | PENDING   | Retry: requeue for another run |
| CANCELLED | PENDING   | Requeue: run again             |

**Terminal lifecycle phases:** `COMPLETED` has no outgoing transitions.
`FAILED` and `CANCELLED` may transition back to `PENDING` (retry/requeue).
**New condition flags** cannot be added while `lifecycle_status` is `COMPLETED`,
`FAILED`, or `CANCELLED`; the UI disables “Add condition” in those phases.

**Invalid transition response:** `400 Bad Request`
```json
{
  "error": {
    "code": "INVALID_TRANSITION",
    "message": "Cannot transition from COMPLETED to RUNNING",
    "details": {
      "current_lifecycle_status": "COMPLETED",
      "requested_status": "RUNNING",
      "allowed_transitions": []
    }
  }
}
```

### 5.2 Condition Statuses (Non-Exclusive)

| Condition              | Meaning                                               |
|------------------------|-------------------------------------------------------|
| `WARNING`              | Something noteworthy but non-fatal has occurred       |
| `PAUSED`               | Execution is temporarily suspended                    |
| `RESOURCE_CONSTRAINED` | Waiting for CPU, memory, or node availability         |

Conditions do **not** follow the lifecycle state machine. They may be added or
removed while the job is non-terminal (`PENDING` or `RUNNING`). Adding a new
condition in a terminal phase is rejected (see §4.3). Removing an active
condition remains allowed in any phase. This keeps lifecycle and conditions as
independent axes (AD-001) while preventing meaningless new flags on finished runs.

Conditions persist across lifecycle transitions unless explicitly removed.

---

## 6. API Endpoints

All endpoints are prefixed with `/api/`. All responses include:
- `X-Request-ID` header (UUID generated per request by middleware)
- `X-Response-Time` header (milliseconds, added by middleware)

### 6.1 Session

| Method | Path               | Auth | Idempotency Key |
|--------|--------------------|------|-----------------|
| GET    | /api/session/   | None | Not required    |

Creates a Django session and sets the CSRF cookie if none exists.

### 6.2 Jobs

| Method | Path                  | Auth    | Idempotency Key |
|--------|-----------------------|---------|-----------------|
| GET    | /api/jobs/         | Session | Not required    |
| POST   | /api/jobs/         | Session | **Required**    |
| PATCH  | /api/jobs/\<id\>/  | Session | **Required**    |
| DELETE | /api/jobs/\<id\>/  | Session | Not required    |

### 6.3 Job Status History

| Method | Path                         | Auth    | Idempotency Key |
|--------|------------------------------|---------|-----------------|
| GET    | /api/jobs/\<id\>/history/ | Session | Not required    |

All `JobStatus` entries for the job, active and deactivated.

### 6.4 Job Audit Log

| Method | Path                       | Auth    | Idempotency Key |
|--------|----------------------------|---------|-----------------|
| GET    | /api/jobs/\<id\>/audit/ | Session | Not required    |

Full immutable audit ledger. Cursor-paginated, newest-first.

### 6.5 Job Event Stream (SSE)

| Method | Path                        | Auth    | Notes                        |
|--------|-----------------------------|---------|------------------------------|
| GET    | /api/jobs/\<id\>/stream/ | Session | Returns `text/event-stream`  |

Real-time stream of `JobAuditLog` entries for the given job.
Query param: `?last_event_id=<uuid>` to resume from a known position.

SSE is served by **Daphne** (ASGI) on a dedicated **`stream`** service (see §14,
AD-003). nginx routes `/api/jobs/<id>/stream/` to Daphne; all other API
traffic goes to Gunicorn **sync** workers. Each SSE connection is a coroutine,
not a held worker thread.

### 6.6 Health

| Method | Path     | Auth | Notes                |
|--------|----------|------|----------------------|
| GET    | /health/ | None | No `/api/` prefix |

### 6.7 Test Reset (Test Settings Only)

| Method | Path                  | Auth | Notes                                            |
|--------|-----------------------|------|--------------------------------------------------|
| POST   | /api/test/reset/   | None | Only registered when `TESTING=True` in settings  |

Truncates all app tables. Called by Playwright `globalSetup.ts` via HTTP.
Never available in development or production settings.

---

## 7. Request / Response Shapes

### Standard Error Envelope

```json
{
  "error": {
    "code": "ERROR_CODE_SCREAMING_SNAKE",
    "message": "Human-readable description",
    "details": {}
  }
}
```

**Error codes:**

| HTTP | Code                    | When                                               |
|------|-------------------------|----------------------------------------------------|
| 400  | `INVALID_TRANSITION`    | Lifecycle state machine violation                  |
| 400  | `INVALID_CONDITION_OP`  | Condition added to terminal job, or unknown type   |
| 400  | `VALIDATION_ERROR`      | Request body fails validation                      |
| 409  | `VERSION_CONFLICT`      | Optimistic lock mismatch on lifecycle transition   |
| 422  | `MISSING_IDEMPOTENCY`   | POST/PATCH missing `Idempotency-Key` header        |
| 429  | `RATE_LIMIT_EXCEEDED`   | > 60 req/min for this session                      |
| 404  | `NOT_FOUND`             | Job does not exist or is soft-deleted              |

### Job Object (used in all job responses)

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "name": "Fluid Dynamics Simulation",
  "lifecycle_status": "RUNNING",
  "active_conditions": ["WARNING", "PAUSED"],
  "current_statuses": [
    {
      "status_type": "RUNNING",
      "category": "LIFECYCLE",
      "since": "2024-01-15T10:35:00Z",
      "notes": "Started on cluster A"
    },
    {
      "status_type": "WARNING",
      "category": "CONDITION",
      "since": "2024-01-15T10:40:00Z",
      "notes": "Memory pressure detected"
    },
    {
      "status_type": "PAUSED",
      "category": "CONDITION",
      "since": "2024-01-15T10:42:00Z",
      "notes": null
    }
  ],
  "version": 3,
  "created_at": "2024-01-15T10:30:00Z",
  "updated_at": "2024-01-15T11:00:00Z"
}
```

`lifecycle_status` and `active_conditions` are convenience fields for the UI.
`current_statuses` is the authoritative set of all active statuses.

### Pagination Envelope

```json
{
  "data": [ ...job objects ],
  "pagination": {
    "next_cursor": "base64encodedcursor",
    "prev_cursor": "base64encodedcursor",
    "has_next": true,
    "has_prev": false,
    "total_count": 1042
  }
}
```

`total_count` is the number of jobs matching the **same** query filters (`lifecycle_status`, `condition`, etc.) as the list request, **before** cursor pagination — not a global table count.

Cursor encoding: `base64(json({"created_at": "ISO8601", "id": "UUID"}))`.
Default page size: 50. Maximum: 200.

### GET /api/session/

**Response 200:**
```json
{ "client_id": "abc123sessionkey", "created": true }
```

### GET /api/jobs/

**Query parameters:**

| Param            | Type   | Values                                            | Default      |
|------------------|--------|---------------------------------------------------|--------------|
| lifecycle_status | string | PENDING, RUNNING, COMPLETED, FAILED, CANCELLED    | (none)       |
| condition        | string | See below                                         | (none)       |
| sort             | string | name, -name, created_at, -created_at              | -created_at  |
| cursor           | string | base64 encoded cursor                             | (none)       |
| page_size        | int    | 1–200                                             | 50           |

**`condition` query (optional):** Omit or empty = no condition filter (all jobs).  
- **`none`** — only jobs with **no** active condition flags (empty `active_conditions`).  
- **Single value** (`WARNING`, `PAUSED`, `RESOURCE_CONSTRAINED`) — jobs that have that active condition.  
- **Comma-separated** (`WARNING,PAUSED`, …) — jobs that have **at least one** of the listed conditions active (OR).  
- **`none` combined with types** (`none,WARNING`, …) — jobs with **no** active conditions **or** at least one of the listed types active (OR across the whole set). Invalid tokens → `400 VALIDATION_ERROR`.
- **`__empty__`** — match **no** jobs (UI: zero condition options selected). Do not combine with comma-separated tokens.

Both `lifecycle_status` and `condition` may be specified simultaneously (AND filter).

### POST /api/jobs/

**Required headers:** `Idempotency-Key`, `Content-Type: application/json`,
`X-CSRFToken`

**Request body:**
```json
{ "name": "ML Model Training" }
```

**Response 201:** Job object with `lifecycle_status: "PENDING"`,
`active_conditions: []`, `version: 1`.

### PATCH /api/jobs/\<id\>/

**Required headers:** `Idempotency-Key`, `Content-Type: application/json`,
`X-CSRFToken`

The body uses a discriminated union on `action`:

**Lifecycle transition** — `version` required; state machine enforced:
```json
{
  "action": "transition",
  "status_type": "RUNNING",
  "version": 1,
  "notes": "Started on cluster A"
}
```

**Add condition** — no version; rejected if lifecycle is terminal (`COMPLETED`,
`FAILED`, `CANCELLED`):
```json
{
  "action": "add_condition",
  "status_type": "WARNING",
  "notes": "Memory pressure detected"
}
```

**Remove condition** — no version:
```json
{
  "action": "remove_condition",
  "status_type": "WARNING",
  "notes": "Memory pressure resolved"
}
```

**Response 200:** Updated Job object.

**Version conflict (409):**
```json
{
  "error": {
    "code": "VERSION_CONFLICT",
    "message": "Job was modified by another request. Refresh and try again.",
    "details": { "provided_version": 1, "current_version": 3 }
  }
}
```

### DELETE /api/jobs/\<id\>/

**Response 204.** Sets `is_deleted=True`, `deleted_at=now()`, emits
`JOB_DELETED` audit event. Does not hard-delete. All `JobStatus` and
`JobAuditLog` records are preserved.

### GET /api/jobs/\<id\>/history/

All `JobStatus` entries (active and deactivated), ordered `activated_at ASC`.

**Response 200:**
```json
{
  "job_id": "...",
  "job_name": "Fluid Dynamics Simulation",
  "history": [
    {
      "id": "...",
      "status_type": "PENDING",
      "category": "LIFECYCLE",
      "is_active": false,
      "activated_at": "2024-01-15T10:30:00Z",
      "deactivated_at": "2024-01-15T10:35:00Z",
      "notes": null
    },
    {
      "id": "...",
      "status_type": "RUNNING",
      "category": "LIFECYCLE",
      "is_active": true,
      "activated_at": "2024-01-15T10:35:00Z",
      "deactivated_at": null,
      "notes": "Started on cluster A"
    },
    {
      "id": "...",
      "status_type": "WARNING",
      "category": "CONDITION",
      "is_active": true,
      "activated_at": "2024-01-15T10:40:00Z",
      "deactivated_at": null,
      "notes": "Memory pressure detected"
    }
  ]
}
```

### GET /api/jobs/\<id\>/audit/

Full audit ledger. Newest-first. Cursor-paginated.

**Response 200:**
```json
{
  "job_id": "...",
  "job_name": "Fluid Dynamics Simulation",
  "data": [
    {
      "id": "...",
      "event_type": "LIFECYCLE_TRANSITIONED",
      "actor_session": "abc123",
      "request_id": "req-uuid",
      "before_state": {
        "lifecycle_status": "PENDING",
        "active_conditions": [],
        "version": 1
      },
      "after_state": {
        "lifecycle_status": "RUNNING",
        "active_conditions": [],
        "version": 2
      },
      "metadata": { "idempotency_key": "client-provided-key" },
      "created_at": "2024-01-15T10:35:00Z"
    }
  ],
  "pagination": { "next_cursor": null, "has_next": false, "total_count": 1 }
}
```

### GET /api/jobs/\<id\>/stream/

**Response headers:**
```
Content-Type: text/event-stream
Cache-Control: no-cache
X-Accel-Buffering: no
```

**Query param:** `?last_event_id=<audit-log-uuid>` (optional).

**SSE event format (one per `JobAuditLog` entry):**
```
id: <audit-log-uuid>
event: job_event
data: {"event_type":"LIFECYCLE_TRANSITIONED","after_state":{...},"created_at":"..."}

```

The async stream polls `JobAuditLog` about every **0.5 seconds** for entries newer
than the last seen timestamp. The browser `EventSource` automatically resends
`Last-Event-ID` on reconnect.

### GET /health/

**Response 200:** `{ "status": "ok", "db": "ok" }`
**Response 503:** `{ "status": "error", "db": "error" }` if `SELECT 1` fails.

---

## 8. Idempotency

**Which endpoints require it:** POST and PATCH.

**Implementation:** DRF Mixin class (`IdempotencyMixin` in `jobs/mixins.py`),
mixed into `JobViewSet`. This — rather than Django middleware — gives access to
the validated `request.data`, DRF's exception handler, and the serialized
response object.

```python
class IdempotencyMixin:
    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if request.method in ('POST', 'PATCH'):
            cached = self._get_cached_response(request)
            if cached:
                raise CachedIdempotentResponse(cached)

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        if request.method in ('POST', 'PATCH') and response.status_code < 500:
            self._store_response(request, response)
        return response
```

**Header:** `Idempotency-Key: <string, max 255 chars>`

**Key scoping:** `{session_key}:{client_provided_key}` — prevents cross-session
key collisions.

**TTL:** 24 hours from `created_at`.

**Missing header on POST/PATCH:** `422 MISSING_IDEMPOTENCY`.

---

## 9. Race Condition Handling

### Server-Side

- All lifecycle transitions: `select_for_update()` inside `transaction.atomic()`.
- Optimistic locking on lifecycle transitions only:
  - Client sends `version` last observed.
  - Service: `Job.objects.filter(id=id, version=provided_version).select_for_update()`.
  - Zero rows → `409 VERSION_CONFLICT`.
  - Success: increment `version`.
- Condition add/remove: no version check. Conditions are idempotent; concurrent
  condition changes cannot produce an inconsistent state.

### Client-Side

- All controls for a job disabled while any mutation for that job is in-flight
  (TanStack Query `isPending` per job id).
- `mutationKey` scoped per job id.
- On `409 VERSION_CONFLICT`: refetch job, show toast
  "Job updated concurrently — changes discarded, please retry."
- `AbortController` cancels stale list-refetch requests.

---

## 10. Middleware Stack

```python
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",           # 1
    "django.contrib.sessions.middleware.SessionMiddleware",   # 2
    "django.middleware.common.CommonMiddleware",               # 3
    "django.middleware.csrf.CsrfViewMiddleware",               # 4
    "jobs.middleware.request_id.RequestIDMiddleware",          # 5
    "jobs.middleware.logging.RequestLoggingMiddleware",        # 6
    "jobs.middleware.timing.RequestTimingMiddleware",          # 7
    "jobs.middleware.rate_limit.RateLimitMiddleware",          # 8
]
```

**Ordering note:** `RequestLoggingMiddleware` is listed before `RequestTimingMiddleware` so that on the response path (inner middleware first), timing runs closer to the view and sets `X-Response-Time` before the logging middleware emits its JSON line.

**Custom middleware:**

| Middleware               | Responsibility                                                   |
|--------------------------|------------------------------------------------------------------|
| RequestIDMiddleware      | Generates UUID; sets `request.request_id`; adds `X-Request-ID` response header |
| RequestTimingMiddleware  | Records `request._start_time`; adds `X-Response-Time: <ms>` response header |
| RequestLoggingMiddleware | Emits one structured JSON log line per request (method, path, status, duration, request_id, session_key) |
| RateLimitMiddleware      | 60 req/min per session key; returns `429` + `Retry-After` on breach; exempts the SSE stream endpoint |

---

## 11. Frontend Architecture

### Layout (single page)

The dashboard is one URL (`/`). After session `ready` (`SessionGate`), a fixed **header** sits above a split **list panel** (always mounted: create form, filters, virtualized infinite list) and **detail panel** (always mounted). On typical desktop widths the main split is approximately **one-third** list (~33% width, capped) and **two-thirds** detail (`flex-1`); small viewports may stack or scroll as needed. Job selection is `selectedJobId` in `App.tsx` (no React Router inside `App`). `main.tsx` wraps the app in `BrowserRouter`: `*` renders `App`; `/jobs/:id` renders a standalone **Job Details** page (`JobStandalonePage`) that can be opened in a new tab, bookmarked, or loaded directly. `SessionSync` accepts a `navigationKey` (list token vs job id) and re-calls `GET /session/` when it changes so CSRF stays fresh; the standalone page includes `SessionSync` with the job id key.

### Directory Layout

```
frontend/src/
├── __tests__/                # Vitest + RTL (mirrors `components/`); not co-located in `components/`
│   └── components/
├── test/
│   └── setup.ts              # jest-dom; shared mocks under `test/mocks/`
├── components/
│   ├── JobListPanel.tsx      # List chrome: form, FilterBar, JobVirtualList, footer
│   ├── JobVirtualList.tsx    # Virtualized list + infinite scroll
│   ├── JobRow.tsx            # Single job row (memoized)
│   ├── JobRowSkeleton.tsx
│   ├── JobDetailPanel.tsx    # Detail drawer: summary, tabs (history / audit / stream)
│   ├── DetailSkeleton.tsx
│   ├── CreateJobForm.tsx
│   ├── FilterBar.tsx
│   ├── SessionGate.tsx       # Loading + connection error UI (session not ready)
│   ├── SessionSync.tsx       # Re-init session when navigationKey changes
│   ├── Header.tsx
│   ├── JobHistoryPanel.tsx
│   ├── JobAuditPanel.tsx
│   ├── EventStreamFeed.tsx   # SSE live feed
│   ├── ErrorBoundary.tsx
│   └── … (badges, chips, transition controls, toasts)
├── hooks/
│   ├── useJobs.ts            # useInfiniteQuery for paginated list
│   └── useJobMutations.ts    # create, transition, conditions, delete
├── lib/
│   ├── api.ts
│   ├── jobLifecycle.ts       # `canAddConditionsToJob` — hide/disable add when terminal
│   ├── SessionContext.tsx
│   ├── session.ts
│   └── sessionRefresh.ts
├── types/
│   └── api.ts
├── main.tsx                  # QueryClientProvider + SessionProvider + BrowserRouter + routes
├── pages/
│   └── JobStandalonePage.tsx # Full-page job detail (route `/jobs/:id`)
└── App.tsx                   # ToastProvider, ErrorBoundary, SessionGate, panels
```

### useJobStream Hook

```typescript
function useJobStream(jobId: string, onEvent: (event: AuditEvent) => void) {
  useEffect(() => {
    const es = new EventSource(`/api/jobs/${jobId}/stream/`);
    es.addEventListener('job_event', (e: MessageEvent) => {
      const parsed = AuditEventSchema.safeParse(JSON.parse(e.data));
      if (parsed.success) onEvent(parsed.data);
    });
    es.onerror = () => es.close();
    return () => es.close();
  }, [jobId, onEvent]);
}
```

On new event: call `queryClient.invalidateQueries({ queryKey: ['jobs', jobId] })`.
Do not apply the SSE payload directly to the cache — always re-fetch from the
server to guarantee consistency.

### Server State Rules

- All server state via TanStack Query. No `useState` for API data.
- No `useEffect` for data fetching (only for SSE EventSource setup).
- List query defaults: `staleTime: 15_000`, `refetchOnWindowFocus: true`, `refetchOnMount: true` (see `main.tsx` `QueryClient`). Job detail queries follow the same client defaults unless overridden.
- `gcTime: 5 * 60 * 1000`.

### Optimistic Update Pattern

**Lifecycle transition:**
1. `onMutate`: snapshot, optimistically set `lifecycle_status` + increment `version`.
2. `onError`: restore snapshot, show error toast.
3. `onSettled`: invalidate `['jobs']` and `['jobs', jobId]`.

**Condition add/remove:**
1. `onMutate`: snapshot, add/remove from `active_conditions` + `current_statuses`.
2. `onError`: restore.
3. `onSettled`: invalidate.

**Delete:**
1. `onMutate`: remove job from list cache immediately.
2. `onError`: restore.
3. `onSettled`: invalidate.

### Zod Schemas (src/types/api.ts)

```typescript
const StatusEntrySchema = z.object({
  status_type: z.string(),
  category: z.enum(['LIFECYCLE', 'CONDITION']),
  since: z.string().datetime(),
  notes: z.string().nullable(),
});

const JobSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  lifecycle_status: z.string(),
  active_conditions: z.array(z.string()),
  current_statuses: z.array(StatusEntrySchema),
  version: z.number().int().positive(),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime(),
});

const AuditEventSchema = z.object({
  id: z.string().uuid(),
  event_type: z.string(),
  actor_session: z.string(),
  request_id: z.string().nullable(),
  before_state: z.record(z.unknown()).nullable(),
  after_state: z.record(z.unknown()).nullable(),
  metadata: z.record(z.unknown()),
  created_at: z.string().datetime(),
});

type Job = z.infer<typeof JobSchema>;
type AuditEvent = z.infer<typeof AuditEventSchema>;
```

### Accessibility

- Icon-only buttons: `aria-label` required.
- `JobStatusBadge`: `role="status"`, `aria-label="Lifecycle: RUNNING"`.
- `ConditionBadge`: `role="note"`, `aria-label="Condition: WARNING"`.
- Job list: `role="list"` / `role="listitem"`.
- Live audit stream: wrapped in `aria-live="polite"` region.
- Focus returns to trigger when panel/modal closes.
- Color never the sole status indicator.

---

## 12. Session Auth + CSRF Pattern

### Session Initialization

1. **Full page load:** `main.tsx` mounts the React tree immediately (`QueryClientProvider` →
   `BrowserRouter` → `SessionProvider`). `SessionProvider` calls `GET /api/session/`
   on mount. Response: `{ client_id, created }`. `client_id` is stored in the session
   module (`setClientId`) and in React context. **`App` does not render job routes until
   `ready` is true** — TanStack Query hooks use `enabled: ready` so list/detail queries
   and mutations do not run with a missing CSRF cookie.
2. **Client-side route changes (React Router):** `SessionSync` runs on `location.pathname`
   changes and calls `GET /api/session/` again so the CSRF cookie is refreshed and
   `client_id` stays in sync with the same browser session.
3. **Full page reload:** A new mount runs `SessionProvider` again; Django issues or reuses
   the session cookie as usual.
4. **403 recovery:** The axios response interceptor refreshes the session via
   `sessionRefresh.ts` (fetch to `/api/session/`, no circular import with `api.ts`),
   updates `setClientId`, re-reads `csrftoken` from `document.cookie`, and retries the
   request once (`_sessionRetried` on the config).
5. Session endpoint calls `django.middleware.csrf.get_token(request)` to force
   the `csrftoken` cookie to be set.

### CSRF Token Flow

```typescript
// Helper
function getCsrfToken(): string {
  return document.cookie
    .split('; ')
    .find(r => r.startsWith('csrftoken='))
    ?.split('=')[1] ?? '';
}

// axios interceptor
api.interceptors.request.use((config) => {
  if (['post', 'patch', 'delete', 'put'].includes(config.method ?? '')) {
    config.headers['X-CSRFToken'] = getCsrfToken();
  }
  return config;
});
```

`CSRF_COOKIE_HTTPONLY = False` (Django default) — JS must read the cookie.
No `@csrf_exempt` anywhere.

### Idempotency Key Injection

```typescript
api.interceptors.request.use((config) => {
  if (['post', 'patch'].includes(config.method ?? '')) {
    config.headers['Idempotency-Key'] ??= crypto.randomUUID();
  }
  return config;
});
```

The mutation caller may pre-set `Idempotency-Key` before the interceptor runs
(e.g., to reuse the same key during a retry).

---

## 13. Performance Strategy

### Database

| Optimization                                              | Rationale                                                       |
|-----------------------------------------------------------|-----------------------------------------------------------------|
| `lifecycle_status` denormalized on Job                    | Zero-JOIN filter + display for the most common status field     |
| Index `(job_id, activated_at DESC)` on JobStatus         | Fast history queries                                            |
| Index `(job_id, is_active, category)` on JobStatus       | Fast current-conditions lookup                                  |
| Index `(job_id, created_at DESC)` on JobAuditLog         | Fast SSE polling and audit page queries                         |
| Partial index on Job `(created_at DESC)` where not deleted| Fast list query scan                                            |
| Cursor pagination                                         | O(log n) at any depth; no page drift                            |
| `prefetch_related` for active conditions on list query    | One extra query for all conditions on the page (not N+1)        |

**List query plan (2 total queries for a page of 50):**
1. Cursor scan of Job using partial index → 50 rows (includes `lifecycle_status`).
2. `prefetch_related` fetches `JobStatus WHERE job_id IN (...) AND is_active=True
   AND category='CONDITION'` → one bulk query.

### Frontend

| Optimization               | Rationale                                              |
|----------------------------|--------------------------------------------------------|
| TanStack Virtual           | Only visible rows in DOM regardless of scroll depth    |
| `useInfiniteQuery`         | Pages loaded on demand                                 |
| `staleTime: 30s` (list)    | Avoids refetch on tab focus                            |
| `staleTime: 10s` (detail)  | More live for actively watched job                     |
| SSE + query invalidation   | Server pushes; client refetches authoritatively        |
| AbortController            | Cancels superseded in-flight list requests             |
| `React.memo` on JobRow     | Prevents re-render of stable rows                      |

---

## 14. Docker Architecture

### Services

| Service   | Image / Build      | Role                                           |
|-----------|--------------------|------------------------------------------------|
| db        | postgres:16-alpine | PostgreSQL database                            |
| migrate   | backend build      | Runs `manage.py migrate` (production settings) then exits |
| backend   | backend build      | Gunicorn sync workers; REST JSON API; port 8000 |
| stream    | backend build      | Daphne ASGI; SSE only; port 8001               |
| frontend  | frontend build     | nginx: SPA + proxies `/api/…/stream/` → stream, other `/api/` → backend |

**Gunicorn command (backend service):**
```
gunicorn config.wsgi:application \
  --bind 0.0.0.0:8000 \
  --worker-class sync \
  --workers=4 \
  --timeout 30
```

**Daphne command (stream service):**
```
daphne config.asgi:application \
  --bind 0.0.0.0 \
  --port 8001 \
  --ping-interval 20 \
  --ping-timeout 30
```

SSE is long-lived on Daphne; Gunicorn uses a normal finite `--timeout` because it
does not serve streams (see AD-003 / AD-007).

**Dependency chain:**
```
db (healthy) → migrate (completed) → backend (healthy) → frontend (starts)
                                  → stream (healthy)   ↗
```

`depends_on` always uses `condition: service_healthy` or
`condition: service_completed_successfully`. No `sleep` anywhere.

### Health Checks

| Service  | Check                                          | Interval | Retries |
|----------|------------------------------------------------|----------|---------|
| db       | `pg_isready -U $POSTGRES_USER -d $POSTGRES_DB` | 5s       | 5       |
| backend  | `curl -f http://localhost:8000/health/`         | 10s      | 5       |
| stream   | `curl -f http://localhost:8001/health/`         | 10s      | 5       |
| frontend | `wget` against `http://127.0.0.1:80/health/`    | 10s      | 3–5     |

### docker-compose.test.yml

Adds the `playwright` service:
```yaml
playwright:
  build: { context: ./e2e }
  environment:
    TEST_BASE_URL: http://frontend:80
  depends_on:
    frontend:
      condition: service_healthy
  restart: "no"
```

`globalSetup.ts` calls `POST /api/test/reset/` before any test runs.
No docker exec or CLI tools inside the Playwright container.

### Backend Dockerfile

```
Stage 1 (builder): python:3.12-slim — pip install deps to /install
Stage 2 (runtime): python:3.12-slim — copy /install + app; run as non-root user
```

### Frontend Dockerfile

```
Stage 1 (builder): node:20-alpine — npm ci --frozen-lockfile; npm run build
Stage 2 (runtime): nginx:alpine — copy dist/; copy nginx.conf
```

### nginx.conf

Job SSE paths (`/api/jobs/<uuid>/stream/`) are proxied to **`stream:8001`**
(Daphne). All other `/api/` traffic goes to **`backend:8000`** (Gunicorn). `proxy_buffering off` is required for SSE upstream.

```nginx
location ~* /api/jobs/.+/stream/ {
    proxy_pass http://stream:8001;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 3600s;
}
location /api/ {
    proxy_pass http://backend:8000;
    proxy_read_timeout 60s;
}
```

### ASGI

`ASGI_APPLICATION = "config.asgi.application"` — Django’s built-in ASGI app runs
async views (SSE) and thread-pools sync views. No Channels.

### Volume Naming

- `postgres_data` — persistent DB data

---

## 15. Makefile Commands

| Target    | Action                                                                            |
|-----------|-----------------------------------------------------------------------------------|
| `build`   | `docker compose build`                                                            |
| `up`      | `docker compose up -d`                                                            |
| `test`    | Test stack: `up -d --build --wait`, `run playwright`, tear down; first step uses bash-only cleanup |
| `win-test`| Same flow as `test`; teardown uses Make ignore-errors so it runs on Windows without bash |
| `stop`    | `docker compose down`                                                             |
| `clean`   | `docker compose down -v --remove-orphans`                                         |
| `seed`    | `docker compose exec backend python manage.py seed_jobs`                          |
| `logs`    | `docker compose logs -f`                                                          |
| `backend-test` | `cd backend && python -m pytest` (host; no Docker)                          |
| `frontend-typecheck` | `cd frontend && npm run typecheck`                                   |
| `frontend-test` | `cd frontend && npm test` (Vitest)                                           |
| `e2e-typecheck` | `cd e2e && npm run typecheck`                                                |
| `frontend-build` | `cd frontend && npm run build`                                            |
| `check-all`   | `backend-test`, `frontend-typecheck`, `frontend-test`, `e2e-typecheck`, `frontend-build` |

---

## 16. Environment Variables

### Database

| Variable            | Description                                    |
|---------------------|------------------------------------------------|
| `POSTGRES_DB`       | PostgreSQL database name                       |
| `POSTGRES_USER`     | PostgreSQL username                            |
| `POSTGRES_PASSWORD` | PostgreSQL password                            |
| `DATABASE_URL`      | Full DSN: `postgresql://user:pass@db:5432/db`  |

### Django Backend

| Variable                 | Description                                              |
|--------------------------|----------------------------------------------------------|
| `SECRET_KEY`             | Django secret key                                        |
| `DEBUG`                  | `True` / `False`                                         |
| `ALLOWED_HOSTS`          | Comma-separated list                                     |
| `DJANGO_SETTINGS_MODULE` | `config.settings.production` / `.development` / `.test` |
| `TESTING`                | `True` only in test settings; enables test reset endpoint|

### Rate Limiting

| Variable               | Description                                     |
|------------------------|-------------------------------------------------|
| `RATE_LIMIT_PER_MINUTE`| Max requests per session per minute (default 60)|

### Frontend / Build

| Variable       | Description                                          |
|----------------|------------------------------------------------------|
| `VITE_API_BASE`| API base path for Vite dev proxy (default `/api`) |

### Testing

| Variable        | Description                                           |
|-----------------|-------------------------------------------------------|
| `TEST_BASE_URL` | URL Playwright uses to reach the app                  |

---

## 17. Testing Strategy

### Framework

**End-to-end:** Playwright only for full-stack behavior. `workers: 1` to prevent shared-state races between tests.

**HTML report:** After a run, view results with `make e2e-report` or `cd e2e && npm run report` (runs `playwright show-report`). Opening `playwright-report/index.html` directly (`file://` or an editor preview) often fails to load the embedded report data and can show every test as skipped or empty.

**Frontend unit:** Vitest + React Testing Library + jsdom (`cd frontend && npm test`). Mocks only — no real HTTP or backend.

### globalSetup.ts

```typescript
export default async function globalSetup() {
  const base = process.env.TEST_BASE_URL ?? 'http://localhost:80';
  const res = await fetch(`${base}/api/test/reset/`, { method: 'POST' });
  if (!res.ok) throw new Error(`DB reset failed: ${res.status}`);
}
```

### Selector Rules

- **Only:** `getByRole()` and `getByTestId()`.
- **Never:** CSS selectors, XPath, text content selectors.

### Wait Strategy

- **Never** `waitForTimeout()`.
- **Always** `expect(locator).toBeVisible()` / `.toHaveText()`.

### Test Independence

Every test is self-contained. `globalSetup` runs once before the suite.

### data-testid Reference

| Element                        | data-testid                        |
|--------------------------------|------------------------------------|
| Job name input                 | `job-name-input`                   |
| Create job submit button       | `create-job-btn`                   |
| Job list container             | `job-list`                         |
| Individual job row             | `job-row-{id}`                     |
| Job name in row                | `job-name-{id}`                    |
| Lifecycle status badge         | `job-lifecycle-status-{id}`        |
| Condition chip                 | `job-condition-{id}-{condition}`   |
| Lifecycle transition button    | `transition-btn-{id}`              |
| Add condition button           | `add-condition-btn-{id}`           |
| Remove condition button        | `remove-condition-btn-{id}-{cond}` |
| Delete button                  | `delete-job-btn-{id}`              |
| History panel / button         | `view-history-btn-{id}`, `history-panel` |
| Audit panel / button           | `view-audit-btn-{id}`, `audit-panel` |
| Audit entry                    | `audit-entry-{auditId}`            |
| Live event feed                | `event-stream-feed`                |
| Status filter dropdown         | `status-filter`                    |
| Condition filter dropdown      | `condition-filter`                 |
| Sort control                   | `sort-control`                     |
| Error boundary fallback        | `error-boundary-fallback`          |
| Error toast                    | `error-toast`                      |
| Form validation error          | `name-validation-error`            |

### Tests to Implement

**Suite: Job Creation**
1. `create job - appears in list with PENDING lifecycle status`
2. `create job - empty name shows validation error`

**Suite: Lifecycle Transitions**
3. `update lifecycle - PENDING to RUNNING shows updated badge`
4. `update lifecycle - RUNNING to COMPLETED disables further transitions`
5. `update lifecycle - FAILED to PENDING (retry) is allowed`
6. `update lifecycle - invalid transition shows structured error`

**Suite: Conditions**
7. `add condition - WARNING chip appears on job row`
8. `remove condition - WARNING chip disappears`
9. `multiple conditions - job shows WARNING and PAUSED simultaneously`

**Suite: Job Deletion**
10. `delete job - job removed from list`

**Suite: Audit Log**
11. `audit log - shows JOB_CREATED event after creation`
12. `audit log - shows LIFECYCLE_TRANSITIONED with before/after state`
13. `audit log - shows CONDITION_ADDED event`

**Suite: Job History**
14. `view history - shows all status entries in chronological order`

**Suite: Filtering & Sorting**
15. `filter and sort controls - present and selectable` (smoke only; full behavior not asserted in E2E)

**Suite: SSE Stream**
16. `event stream - lifecycle transition appears in live feed without refresh`

---

## 18. Stretch Goals

All implemented in this spec:

- **Multiple Concurrent Conditions** — `CONDITION` category on `JobStatus`
- **Immutable Audit Ledger** — `JobAuditLog` with before/after state snapshots
- **Real-Time Event Stream** — SSE via `GET /api/jobs/<id>/stream/`
- **Job Status History View** — `GET /api/jobs/<id>/history/` + `JobHistoryPanel`
- **Filtering/Sorting** — lifecycle_status + condition filters + sort controls
- **Job Details View** — React Router `/jobs/:id` with history, audit, live stream
- **Soft Delete with Audit Trail** — `is_deleted` + `deleted_at` + `JOB_DELETED` audit event

---

## 19. Performance Considerations (README pre-write)

### Cursor vs Offset Pagination

Offset pagination (`LIMIT 50 OFFSET 10000`) scans and discards 10,000 rows — O(n)
per request at depth. With millions of jobs, deep pages become prohibitively slow,
and new jobs inserted between requests cause page drift.

Cursor pagination uses the last-seen row's `(created_at, id)` as an opaque token:
```sql
WHERE (created_at, id) < ($cursor_created_at, $cursor_id)
ORDER BY created_at DESC, id DESC LIMIT 50
```
With a composite B-tree index this is O(log n) at any depth, with no page drift.

### Lifecycle Status Denormalization

Without `lifecycle_status` on `Job`, a list query for 50 jobs would require either
50 correlated subqueries (N+1) or a lateral JOIN to find each job's current
lifecycle. The denormalization accepts slightly more complex write logic (one extra
`UPDATE` inside an already-atomic transition) in exchange for zero-cost reads. For
a read-heavy dashboard this is the correct trade-off.

### Condition Data via Prefetch

Active conditions are not denormalized. Instead, a single `prefetch_related` call
fetches all active CONDITION rows for the entire page in one `WHERE job_id IN (...)`
query. Total: 2 queries per page regardless of page size.

### Virtual Scrolling

TanStack Virtual renders only the rows visible in the viewport plus a small
overscan buffer. Mounted and unmounted as the user scrolls. Combined with
`useInfiniteQuery` loading pages on demand, the UI remains smooth with
arbitrarily many loaded jobs.

---

## 20. Architectural Decisions Log

### AD-001: Multi-Condition Status Model

**Decision:** `JobStatus.category` = `LIFECYCLE` | `CONDITION`. One active
LIFECYCLE status (state machine); zero or more active CONDITION statuses (free).

**Rationale:** Production schedulers (Kubernetes, Argo, AWS Batch) model state as
phase + conditions. Collapsing to one field loses information.

**Trade-off:** API consumers receive `current_statuses` as a list. Convenience
fields `lifecycle_status` and `active_conditions` are provided for simple cases.

### AD-002: Immutable Audit Ledger (JobAuditLog)

**Decision:** Every mutation emits one `JobAuditLog` row with `before_state` /
`after_state` JSON snapshots. Never updated or deleted.

**Rationale:** A ledger answers "what was the state at time T?" without
reconstructing from ordered events. Captures context (session, request_id) that
`JobStatus` alone does not.

**Trade-off:** One extra INSERT per mutation. Acceptable for a read-heavy dashboard.

### AD-003: SSE via async Django view + Daphne (no Channels)

**Decision:** SSE uses an async Django view (`JobStreamView`) running under
Daphne on a dedicated service. Gunicorn sync workers handle all other API
requests on a separate service. nginx routes stream paths to Daphne and
everything else to Gunicorn.

**Rationale:** Async views let each SSE connection run as a coroutine — no
thread is held for the connection lifetime. Hundreds of simultaneous SSE
clients consume hundreds of coroutines, not hundreds of threads. Keeping
Daphne separate from Gunicorn means SSE load cannot exhaust the API worker pool.

**Trade-off:** Two backend services instead of one. Both are stateless and
share the same Docker image so operational complexity is minimal. No Redis, no
Channels, no pub/sub — just async Django and Daphne.

**Production upgrade path:** Add a channel layer (Redis + django-channels) so
events are pushed immediately rather than polled on a short interval. The async
view structure is already in place for this upgrade.

### AD-004: Idempotency as DRF Mixin (not Django Middleware)

**Decision:** `IdempotencyMixin` is a DRF view mixin, not a `MIDDLEWARE` entry.

**Rationale:** DRF middleware sees raw request bytes. The mixin sees validated
`request.data`, can use DRF's exception handler, and can access the serialized
response object to cache it.

### AD-005: CSRF via Cookie + X-CSRFToken Header

**Decision:** Standard Django CSRF with cookie + header. Session endpoint calls
`get_token(request)` to force cookie issuance. Axios interceptor reads cookie and
injects header. No `@csrf_exempt` anywhere.

**Rationale:** Standard Django approach; no special configuration required.

### AD-006: Test DB Reset via HTTP Endpoint

**Decision:** `POST /api/test/reset/` registered only when `TESTING=True`.
`globalSetup.ts` calls it via HTTP. No docker exec.

**Rationale:** The Playwright container can only communicate over HTTP — same as
real users. Keeps the reset in one interface. Guarded by settings flag.

### AD-007: Gunicorn Sync Workers (API only)

**Decision:** The **`backend`** service runs `--worker-class=sync --workers=4
--timeout=30` for all REST JSON APIs. Long-lived SSE is **not** served by
Gunicorn (see AD-003).

**Rationale:** Sync workers are simple and sufficient for request/response API
traffic. SSE is isolated on Daphne so Gunicorn workers are not blocked by open
streams.

**Trade-off:** SSE polling still queries the database on a short fixed interval;
a future Redis pub/sub layer would push events immediately.
