# Job Management Dashboard — Submission Summary

## Candidate Notes

I approached this assignment by locking the contracts first in **SPEC.md**, then building from the database up: models and middleware, then **services.py** as the only place lifecycle rules and **JobAuditLog** writes happen, then DRF and finally the React client with **TanStack Query** and **TanStack Virtual**. I kept mutating paths inside **`transaction.atomic()`** with **`select_for_update()`** and used the **`version`** field for optimistic locking so concurrent tabs get a clear **409** instead of silent corruption.

What I am most proud of is the combination of an **immutable audit ledger** (before/after JSON on every change), **cursor-based pagination** with a composite index for stable list performance at scale, and splitting **Gunicorn** (REST) from **Daphne** (SSE) so long-lived streams do not starve API workers. I consciously traded **polling JobAuditLog** every **500ms** per SSE client for implementation simplicity—documented as a known limitation with a **Redis + Channels** upgrade path—and I accepted **silent skips** in **bulk transition** so one bad row does not fail an entire batch, with counts returned in the API response.

## How to Run

### Prerequisites

- make
- docker
- docker compose v2
- bash

### Run the full test suite

```bash
cp .env.example .env
make test
```

Expected output: **16** Playwright tests passing, all services healthy, exit code 0.

### Run the application interactively

```bash
make up
```

Open http://localhost:80

### Run backend unit tests locally (no Docker)

```bash
make backend-test
```

Expected output: **66** tests passing.

## Architecture Summary

| Layer | Technology | Notes |
|-------|-----------|-------|
| Database | PostgreSQL 16 | Cursor-indexed for pagination |
| API | Django 5.0.4 + DRF 3.15.1 | Sync, gunicorn workers |
| Streaming | Django ASGI + Daphne | Async SSE, separate service |
| Frontend | React 18 + TypeScript 5 | Single page, panel layout |
| State | TanStack Query v5 | Optimistic updates + rollback |
| Virtualisation | TanStack Virtual v3 | DOM-efficient list rendering |
| Testing | Playwright 1.44.1 | Full stack E2E, 16 tests |

## Key Design Decisions

### Multi-condition status model

**JobStatus.category** splits **LIFECYCLE** (exactly one active row, state machine enforced by **`VALID_TRANSITIONS`**) from **CONDITION** (zero or more concurrent flags). That mirrors how **Kubernetes**, **Argo**, and **AWS Batch** separate phase from conditions instead of collapsing everything into one string.

### Immutable audit ledger

**JobAuditLog** records every mutation with **`before_state`** and **`after_state`** snapshots plus **`event_type`**, session, and request id. Rows are append-only in practice. This gives a defensible audit trail for debugging and compliance beyond what a status history table alone would provide.

### Async SSE architecture

REST traffic runs on **Gunicorn** sync workers on **:8000**. The **stream** service runs **Daphne** on **:8001** for **SSE** only. Long-lived **EventSource** connections must not occupy a sync worker process; nginx routes **`/stream/`** URLs to Daphne so API workers stay available for JSON.

### Optimistic locking

Each lifecycle transition increments **`Job.version`** inside the same transaction as the status change. **`transition_job`** rejects a stale **`version`** with **`OptimisticLockError`**, mapped to **HTTP 409** so the client refetches and retries.

### Cursor pagination

**Offset** pagination does **O(n)** work at deep pages and drifts when rows are inserted. This API uses opaque cursors over **`(created_at, id)`** with a **composite B-tree index** so each page is an **O(log n)** seek.

## Performance Considerations

**Cursor vs offset** — The list uses opaque cursors over **`(created_at, id)`** with a **WHERE** clause that seeks after the last row, backed by a **composite index**, so cost stays **O(log n)** at any depth and avoids page drift from concurrent inserts.

**Denormalized lifecycle** — **`lifecycle_status`** on **Job** avoids **N+1** or heavy joins to discover the current lifecycle for each row on a page; writes pay an extra **UPDATE** inside **`transition_job`**, which already runs in a transaction.

**Prefetch** — Active conditions use **`prefetch_related`** with a filtered **`Prefetch`**, so the list endpoint uses **two queries per page** (jobs + conditions), independent of page size.

**Virtual scrolling** — **TanStack Virtual** mounts only visible rows plus overscan; **`useInfiniteQuery`** loads cursor pages as the user scrolls, keeping the DOM small.

## Stretch Goals Implemented

- Multiple concurrent conditions (WARNING, PAUSED, RESOURCE_CONSTRAINED) independent of lifecycle status
- Immutable audit ledger with before/after state snapshots
- Real-time event stream via SSE (per-job detail view)
- Job status history view
- Filtering by status and condition, sorting by name and date
- Soft delete with audit trail
- Bulk operations (select, bulk transition, bulk delete)
- Anonymous session auth with CSRF, rate limiting, idempotency keys

## AI Usage

I used **Claude** via **claude.ai** and the **Cursor IDE** (with Claude as the coding model) for design, implementation, and test planning. Every prompt and its outcome is logged in **`PROMPTS.md`** so the evaluator can see what was asked, what files changed, and what went wrong.

The work was deliberately split into **one-concern-per-prompt** (numbered **001–013** in **PROMPTS.md**). Each prompt ended with a **test gate** (pytest count, `npm run typecheck`, Playwright run) before moving on, which reduced compound failures that are hard to bisect.

**Concrete corrections from the log:** (1) **Prompt 005** — an early guard blocked **`add_condition`** on **COMPLETED** jobs; **SPEC AD-001** requires conditions to be independent of lifecycle, so the guard was removed and a regression test added. (2) **Prompt 003** — **`RequestTimingMiddleware`** had to be ordered so **`X-Response-Time`** exists before **`RequestLoggingMiddleware`** records the response; middleware was switched to plain **`__call__`** and order adjusted. (3) **Prompt 010** — a **DRF `APIView`**-style SSE handler does not match how async streaming is wired; **`JobStreamView`** was implemented as **`django.views.View`** with **`async def get`** under **Daphne** (see **PROMPTS.md**).

## Time Spent

Approximately **4.5** hours total across backend, frontend, infrastructure, testing, and documentation.

## Prompt Log

See **PROMPTS.md** for the complete log of every prompt used during development including issues encountered and fixes applied.
