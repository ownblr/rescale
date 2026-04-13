# Job Management Dashboard

Full-stack job lifecycle dashboard: Django REST API, React + Vite + TypeScript frontend, PostgreSQL, nginx, Docker. See **SPEC.md** for contracts and architecture.

---

## Quick Start

Exact steps (bash):

```bash
git clone <repo-url>
cd <project-dir>
cp .env.example .env
make test
make up
```

Optional (bash)

```bash
make seed # Run after make up, seed database with 200 mock jobs
```

1. **Prerequisites:** `make`, Docker, Docker Compose v2, bash (Git Bash on Windows is fine).
2. Edit `.env` and set `SECRET_KEY` and passwords as needed.
3. `**make test`** — builds images, starts the test stack (`db`, one-shot `**migrate`**, `**backend**`, `**stream**`, `**frontend**`, then `**playwright**`), runs Playwright E2E, tears down. Use a project path **without spaces** and **not** on OneDrive if Docker build fails (see *Known limitations*). The `**migrate`** service exits **0** after Django migrations; Compose continues once `**migrate`** completes successfully.
4. `**make up`** — starts the interactive stack (detached).
5. Open **[http://localhost:80](http://localhost:80)** (or the host port in `FRONTEND_PORT`).

### API documentation (Swagger / ReDoc)

With the stack running, **drf-spectacular** exposes the OpenAPI schema and two interactive UIs; nginx proxies them with the rest of `**/api/`**:


|                    | URL (default host port **80**)                                                     |
| ------------------ | ---------------------------------------------------------------------------------- |
| **Swagger UI**     | [http://localhost/api/schema/swagger-ui/](http://localhost/api/schema/swagger-ui/) |
| **ReDoc**          | [http://localhost/api/schema/redoc/](http://localhost/api/schema/redoc/)           |
| **OpenAPI schema** | [http://localhost/api/schema/](http://localhost/api/schema/) (YAML)                |


If you mapped the frontend with a different `**FRONTEND_PORT`**, use that port instead of **80**.

### Features (bulk operations)

Jobs can be selected individually or all at once using the checkbox column in the job list. With one or more jobs selected a bulk action bar appears allowing batch status transitions and batch deletion. The backend processes bulk operations in a single transaction with `select_for_update`, skipping jobs where a transition is invalid rather than failing the entire batch.

---

## Makefile commands


| Command             | What it does                                                                                                                   |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `make build`        | `docker compose build` — build all images for the default stack.                                                               |
| `make up`           | `docker compose up -d` — start **db**, one-shot **migrate**, **backend**, **stream**, **frontend**.                            |
| `make stop`         | `docker compose down` — stop containers (keeps volumes).                                                                       |
| `make clean`        | `docker compose down -v --remove-orphans` — remove containers and named volumes.                                               |
| `make logs`         | `docker compose logs -f` — follow all service logs.                                                                            |
| `make seed`         | `docker compose exec backend python manage.py seed_jobs --count 20` — sample data.                                             |
| `make test`         | Full E2E: `docker-compose.test.yml` down (best-effort), `up -d --build --wait`, `run --rm playwright`, then tear down volumes. |
| `make backend-test` | Run `**python -m pytest`** in `**backend/`** (host Python; no Docker).                                                         |


---

## Architecture (Docker)


| Service      | Role                                                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **db**       | PostgreSQL **16** — primary data store.                                                                                                          |
| **migrate**  | One-shot container: runs `**python manage.py migrate`**, exits **0**, gates **backend** and **stream**.                                          |
| **backend**  | **Gunicorn** with **sync** workers on **:8000** — all REST API requests.                                                                         |
| **stream**   | **Daphne** (ASGI) on **:8001** — **SSE** (`/api/jobs/<id>/stream/`) only. Kept separate so long-lived SSE connections do not tie up API workers. |
| **frontend** | **nginx** — serves the built **React** SPA and proxies `**/api/`** to **backend** or **stream** by path.                                         |


---

## Design decisions

### Multi-condition status model

A job has **two independent axes**: **lifecycle phase** (PENDING → RUNNING → terminal states) and **condition flags** (WARNING, PAUSED, RESOURCE_CONSTRAINED). Production systems do not collapse these into one string: **Kubernetes** separates Pod phase from conditions; **Argo Workflows** uses phase plus message/conditions; **AWS Batch** uses job status plus reason/detail. Here, `**JobStatus.category`** is either `LIFECYCLE` (exactly one active row drives the state machine) or `CONDITION` (zero or more concurrent flags). That split lets the API expose `lifecycle_status` and `active_conditions` without losing information.

### State machine enforcement

`**VALID_TRANSITIONS`** in `jobs/services.py` is the source of truth. The UI mirrors transitions for UX, but **invalid transitions are rejected on the server**. Each mutating path runs inside `**@transaction.atomic`** with `**select_for_update()`** on the job row so two concurrent writers serialize; combined with the `**version**` field, a stale client gets `**OptimisticLockError**` → HTTP **409** with structured error details. The client must refetch and retry with the current version.

### Immutable audit ledger

`**JobAuditLog`** stores one row per mutation with `**before_state`** and `**after_state**` JSON snapshots, `**event_type**`, session, and request id. The model uses `**default_permissions = ()**` so Django’s default change/delete permissions are not granted—rows are append-only in practice. This answers **who changed what, when, and from which state to which**, including context that `**JobStatus`** history alone does not (e.g. cross-field snapshots for compliance and debugging).

### Idempotency

`**IdempotencyMixin`** wraps **POST**/**PATCH** views that accept `**idempotency_key`**. The cache key is `**session_key:client_key`**, responses are stored for **24 hours**, and **only 2xx** responses are cached. This is implemented as a **DRF view mixin** (not Django middleware) so it runs **after** DRF validation and can cache the **serialized** response body.

### Session-based anonymous auth

The first `**GET /api/session/`** creates a Django session, returns `**client_id`**, and `**get_token**` issues the **CSRF** cookie. The browser sends the session cookie on later requests; the frontend’s axios interceptor adds `**X-CSRFToken`**. Rate limiting uses the **session key** as the bucket. This pattern is the same foundation a future **JWT** or **OAuth2** layer would sit beside for signed-in users.

### SSE (async view + Daphne)

The job stream is an **async** Django view that polls `**JobAuditLog`** about every **500ms** and yields `**StreamingHttpResponse`** chunks. **Django Channels** is not used: no **Redis** in this stack. `**docker-compose.yml`** runs a dedicated `**stream`** service (**Daphne** on port **8001**) separate from `**backend`** (**Gunicorn** sync workers on **8000**); **nginx** routes `/api/jobs/<id>/stream/` to Daphne and the rest of `/api/` to Gunicorn, so SSE fan-out does not exhaust API workers. A future upgrade can add **Channels + Redis** for push-based events instead of polling.

---

## Performance considerations

**Cursor vs offset pagination.** Offset pagination (`LIMIT 50 OFFSET 10000`) must **scan and discard** earlier rows—cost grows with depth (**O(n)** work per request at large offsets)—and concurrent inserts cause **page drift**. This API uses **opaque cursors** over `**(created_at, id)`** with a **WHERE** clause that seeks after the last row, which with a **composite B-tree index** stays efficient at any depth (**O(log n)** seek cost) and avoids drift.

**Lifecycle status denormalization.** Storing `**lifecycle_status`** on `**Job`** avoids, for each list page, **N+1** queries or heavy **lateral joins** to discover the current lifecycle from status rows. Writes pay an extra `**UPDATE`** inside an already-atomic `**transition_job`**; reads stay cheap—appropriate for a **read-heavy** dashboard.

**Condition data via prefetch.** Active conditions use `**prefetch_related`** with a filtered `**Prefetch`** so one extra query loads all active CONDITION rows for the jobs on the page (**two queries per page**, independent of row count on that page).

**Virtual scrolling.** The list uses **TanStack Virtual** to mount only **visible** rows (plus overscan) and **TanStack Query `useInfiniteQuery`** to load **cursor pages** as the user scrolls, so the DOM stays small even when many jobs are loaded client-side.

---

## Testing strategy

1. **Django unit tests** (`jobs/tests/test_*.py`) — **66** tests including view tests; `**config.settings.test`** uses SQLite, fast feedback.
2. **DRF API tests** (`jobs/tests/test_views.py`) — same run, `**APIClient`**, session and idempotency covered.
3. **Playwright E2E** (`e2e/tests/`) — **16** tests against the **full Docker** stack in `**docker-compose.test.yml`** with `**TESTING=True`** for `**POST /api/test/reset/**`.

`**workers: 1**` in Playwright avoids shared browser state and ordering flakes. `**globalSetup**` waits for `**/health/**` then resets the DB over **HTTP** (see SPEC **AD-006**) so the runner never needs `**docker exec`**.

---

## Environment variables

Grouped by concern; defaults are typical local/Docker values—see `**.env.example`** for the full file.

### Database (`db` service + Django)


| Variable            | Description                                                                          | Default (example) |
| ------------------- | ------------------------------------------------------------------------------------ | ----------------- |
| `POSTGRES_DB`       | Database name                                                                        | `jobdash`         |
| `POSTGRES_USER`     | DB user                                                                              | `jobdash`         |
| `POSTGRES_PASSWORD` | DB password                                                                          | (set in `.env`)   |
| `POSTGRES_HOST`     | Hostname (`db` in Compose)                                                           | `db`              |
| `POSTGRES_PORT`     | Port                                                                                 | `5432`            |
| `DATABASE_URL`      | Optional full DSN (not read by current settings; Django uses `**POSTGRES_***` above) | empty             |


### Django (`migrate`, `backend`, `stream`)


| Variable                 | Description                                                                                                                  | Default (example)                                 |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `SECRET_KEY`             | Django secret                                                                                                                | generate for production                           |
| `DEBUG`                  | Shown in `.env.example` for reference; `**config.settings.production**` sets `**DEBUG=False**` (not read from env in Docker) | `False`                                           |
| `ALLOWED_HOSTS`          | Comma-separated hosts                                                                                                        | include `backend`, `stream`, `frontend` as needed |
| `DJANGO_SETTINGS_MODULE` | Settings module                                                                                                              | `config.settings.production` in Docker            |
| `CORS_ALLOWED_ORIGINS`   | CORS origins (dev/API split)                                                                                                 | `http://localhost:80`                             |
| `TESTING`                | Enables test reset route                                                                                                     | `False`; `True` in `docker-compose.test.yml`      |


**Rate limiting:** `RateLimitMiddleware` uses a fixed **60 requests per 60s** window per session in code (not configured via an env var in this repository).

### Frontend (host port)


| Variable        | Description                         | Default |
| --------------- | ----------------------------------- | ------- |
| `FRONTEND_PORT` | Host port mapped to container `:80` | `80`    |


### E2E


| Variable        | Description                   | Default              |
| --------------- | ----------------------------- | -------------------- |
| `TEST_BASE_URL` | Playwright base URL in Docker | `http://frontend:80` |


### Vite (local dev only)


| Variable        | Description        | Default |
| --------------- | ------------------ | ------- |
| `VITE_API_BASE` | API prefix for dev | `/api`  |


---

## Known limitations and future work

**SSE thread model.** Each SSE connection holds a **Daphne** coroutine in the `**stream`** service. The current implementation polls `**JobAuditLog`** about every **500ms** per connected client. A production upgrade path is a **channel layer** (**Redis** + **django-channels**) for push-based delivery instead of polling.

**Real-time list updates.** The job list panel refreshes via **TanStack Query** invalidation after mutations from this browser session. It does **not** receive push updates when an external system changes a job outside the current session. A global SSE feed or short-interval polling would address that.

**No user accounts.** Session auth is **anonymous**. The middleware stack, rate limiting, idempotency keys, and audit log are structured so **user identity** could be added later without architectural rewrites.

**Bulk transition skips.** When bulk transitioning, jobs in an invalid state for the target status are **silently skipped**. The API response includes a **skipped** count. This is intentional so a subset of bad rows does not fail the entire batch.

**No external worker integration.** The API supports lifecycle transitions (including **CANCELLED**) and conditions, but **nothing** polls an external batch system or reconciles state from HPC schedulers—a real deployment would add **workers**, **webhooks**, or **message queues**.

**Seed data is synthetic.** `**seed_jobs`** generates random names and transitions for demos. Production jobs would originate from **your** scheduler or API, not this command.

**Docker on cloud-synced folders.** Docker Desktop on Windows may fail to build with `**invalid file request`** when the project lives under **OneDrive**. Clone or copy the repo to a **local path without spaces** (see **PROMPTS.md** Prompt 007).

---

## AI usage and prompt engineering

I used **Claude** (Anthropic) through the **claude.ai** web app and **Cursor** with Claude as the coding model. Prompts and outcomes are recorded in `**PROMPTS.md`** in this repository.

### Tooling used

- **Cursor IDE** for editing, terminal commands, and multi-file changes.
- **Claude** for architecture, implementation, and test planning against **SPEC.md** and `**.cursor/rules/*.md`**.

### Prompting approach

Work was split into **numbered prompts** (**001–020** in **PROMPTS.md**), each focused on **one concern** (one layer or one feature slice at a time). Each prompt **referenced SPEC.md** and the relevant **Cursor rule** file where applicable, and ended with an explicit **test gate** (pytest count, `npm run typecheck`, Playwright count) before moving on. **Large combined prompts** tend to produce **compound errors** that are hard to bisect; **one-concern-per-prompt** with gates keeps the tree green.

### What worked well

1. **Prompt 004 — Services layer** (see **PROMPTS.md**): Asking for `**VALID_TRANSITIONS`**, `**select_for_update`**, optimistic locking, and `**JobAuditLog**` writes in `**services.py**` with **pytest** first produced a coherent layer; the suite grew in a controlled way.
2. **Prompt 006 — Frontend**: Pinning **npm** versions from SPEC and requiring **Zod** at API boundaries avoided drift between types and JSON.
3. **Explicit middleware order** in **Prompt 003**: Referencing SPEC §10 avoided logging **before** `**X-Response-Time`** was set.

### What required correction

1. **Conditions on COMPLETED jobs:** An early guard blocked adding conditions when lifecycle was **COMPLETED**; **SPEC AD-001** says conditions are **independent** of lifecycle. That was fixed (with a **regression test**) once the spec was re-read—documented in **PROMPTS.md** around **Prompt 005**.
2. **Request timing vs logging:** `**RequestTimingMiddleware`** had to apply `**X-Response-Time`** in an order compatible with **RequestLoggingMiddleware** (plain `__call__` vs `**MiddlewareMixin`**) so logs saw the header—caught during middleware work before services landed.
3. **Docker build on OneDrive:** Not a model bug—**Docker Desktop** + **BuildKit** + **cloud-synced paths** caused `**invalid file request`** during `**COPY`**. Fix is **environmental**: run `**make test`** from a normal disk path (see **PROMPTS.md** Prompt 007).
4. **Async SSE dispatch:** An early **Prompt 010** sketch assumed **DRF `APIView`** for `**JobStreamView**`; `**APIView**` does not await `**async def**` handlers the way we need. The implementation uses `**django.views.View**` with `**async def get**` under **Daphne** so streaming works (see **PROMPTS.md**).

### Prompt refinement observations

**Concrete constraints** beat vague instructions: e.g. **“no business logic in views”**, **“no signals”**, **“`select_for_update` on every write path”** produced code that matched **SPEC** and **backend.md** consistently. Copy-pasting the **exact test command and expected pass count** into the prompt forced **self-checking** before declaring a prompt done, which reduced false “finished” states.

---

This project was built as a take-home exercise per **SPEC.md**.