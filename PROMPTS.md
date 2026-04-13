# Prompt Log

## How to use this file

After every AI-assisted interaction, add an entry below following the template.
Include the exact prompt text, what files were created or modified, any errors
the AI made, and how you corrected them. This log is part of the deliverable
and demonstrates prompt engineering judgment to the evaluator.

Number prompts sequentially. Entries are listed in ascending prompt number order
(Prompt 001 first).

---

Prompt 001 — Project Scaffolding

Date: 2026-04-09

Prompt: Scaffold the monorepo: folder structure, .cursor/rules/ files, PROMPTS.md, .env.example, docker-compose files, Makefile, directory tree per assignment, and placeholder sources.

Files changed: Full monorepo directory structure; .cursor/rules/backend.md, frontend.md, testing.md, docker.md, general.md; .env.example; docker-compose.yml; docker-compose.test.yml; Makefile; placeholder .py, .tsx, .ts, .json; .gitkeep files.

Issues encountered: None recorded in the original entry (placeholders left for post-review).

Fixes applied: None recorded in the original entry.

---

Prompt 002 — Django models and migrations

Date: 2026-04-09

Prompt: Build Django backend models and migrations only: config/settings (base, development, test, production), manage.py, root urlconf with /health/ stub and jobs.urls under /api/v1/, jobs models per SPEC (Job, JobStatus, JobAuditLog, IdempotencyKey, TextChoices), pinned requirements.txt, makemigrations, indexes and manage.py check. Do not touch views, serializers, services, or non-root urls beyond stubs.

Files changed: backend/config/settings/*.py; backend/config/urls.py; backend/manage.py; backend/config/wsgi.py; backend/jobs/models.py; backend/jobs/migrations/0001_initial.py; backend/requirements.txt (incl. django-cors-headers); backend/jobs/urls.py (empty urlpatterns); .env.example (POSTGRES_*, CORS).

Issues encountered: Local Python 3.13 lacked psycopg2-binary 2.9.9 wheel; migration generated using a compatible wheel for the session while requirements stayed pinned per SPEC.

Fixes applied: Used compatible psycopg2-binary only to generate migration; Docker/Python 3.12 matches pinned deps.

---

Prompt 003 — Custom middleware stack

Date: 2026-04-09

Prompt: Build four custom middleware classes (RequestIDMiddleware, RequestTimingMiddleware, RequestLoggingMiddleware, RateLimitMiddleware), wire MIDDLEWARE, CACHES, and LOGGING in base.py, package exports in jobs/middleware/__init__.py. Do not touch models, views, serializers, services, or urls.

Files changed: backend/jobs/middleware/request_id.py, timing.py, logging.py, rate_limit.py, __init__.py; backend/config/settings/base.py.

Issues encountered: Task error code RATE_LIMITED vs SPEC envelope RATE_LIMIT_EXCEEDED; implemented per prompt.

Fixes applied: RequestTimingMiddleware switched to plain __call__ (no MiddlewareMixin); middleware order updated to RequestID → Logging → Timing → RateLimit so X-Response-Time is set before logging; SPEC.md §10 updated.

---

Prompt 004 — Services layer, state machine, pytest suite

Date: 2026-04-09

Prompt: Implement jobs/services.py (create_job, transition_job, add/remove condition, delete_job, get_job_history, get_job_audit_log, helpers, exceptions), SQLite test settings, RATE_LIMIT_ENABLED in rate limit middleware, pytest + pytest-django, backend/pytest.ini, backend/Makefile.test, jobs/tests/test_services.py full coverage; no views/serializers/urls.

Files changed: backend/jobs/services.py; backend/jobs/tests/test_services.py; backend/jobs/tests/conftest.py; backend/conftest.py; backend/pytest.ini; backend/Makefile.test; backend/config/settings/test.py; backend/config/settings/base.py (RATE_LIMIT_ENABLED); backend/requirements.txt (pytest, pytest-django).

Issues encountered: SQLite concurrent transition test initially raised database locked instead of OptimisticLockError; adjusted test expectations for SQLite vs PostgreSQL.

Fixes applied: Added SQLite OPTIONS.timeout; concurrent test assertion updated; 30 tests passing.

---

Prompt 005 — DRF serializers, views, URLs, Docker dev

Date: 2026-04-09

Prompt: Serializers and APIView endpoints; idempotency mixin; session, health, test reset; cursor pagination; SSE stream; docker-compose.dev.yml, Dockerfile, seed_jobs, view tests; service tests must remain green.

Files changed: backend/jobs/serializers.py, views.py, urls.py; config/urls.py (HealthView); RateLimitMiddleware exempt session; jobs/tests/test_views.py; backend/Dockerfile; backend/docker-compose.dev.yml; backend/Makefile.dev; jobs/management/commands/seed_jobs.py; SPEC updates (AD-001, etc.).

Issues encountered: Prefetch to_attr list vs queryset handling for active conditions; Docker unavailable on host for some runs.

Fixes applied: JobListSerializer handles prefetched list; serializer fixes; removed obsolete compose version key.

---

Prompt 006 — Complete frontend + full stack Docker

Date: 2026-04-09

Prompt: Full React/Vite/TypeScript/Tailwind frontend (Zod API client, TanStack Query + virtualized list, mutations, SPEC data-testids, nginx, docker-compose with db/migrate/backend/frontend, .env.example, Makefile). Backend unchanged; 55 tests green.

Files changed: frontend/ (full app); frontend/nginx.conf; frontend/Dockerfile; root docker-compose.yml; .env.example; Makefile (seed count).

Issues encountered: PowerShell command chaining; e2e Dockerfile not yet present for make test.

Fixes applied: Axios interceptor typing; DB healthcheck shell variables in compose.

---

Prompt 007 — Playwright E2E + make test

Date: 2026-04-09

Prompt: Add Playwright E2E (e2e/ package, globalSetup health + DB reset, helpers, SPEC-aligned tests, Dockerfile on mcr.microsoft.com/playwright, docker-compose.test.yml with TESTING=True, Makefile test target), TESTING in production.py from env.

Files changed: e2e/package.json, playwright.config.ts, global-setup, Dockerfile, tests/*, helpers; docker-compose.test.yml; Makefile test; backend/config/settings/production.py (TESTING); backend/config __init__ files.

Issues encountered: Docker build on OneDrive path failed with BuildKit invalid file request; make test not always runnable in that environment.

Fixes applied: globalSetup uses context request + fetch reset with CSRF; TESTING parsing accepts True/1/yes.

---

Prompt 008 — Session + CSRF refresh on SPA route changes

Date: 2026-04-09

Prompt: Session token lost when navigating routes; session must persist; full reload new token.

Files changed: frontend/src/components/SessionSync.tsx; SessionProvider.tsx (initialClientId, refreshSession); frontend/src/lib/api.ts (403 path setClientId); App.tsx; main.tsx; SPEC.md §12.

Issues encountered: None blocking.

Fixes applied: Route-change refresh of session and CSRF; client_id kept aligned.

---

Prompt 009 — Gunicorn worker timeout vs SSE

Date: 2026-04-09

Prompt: Address WORKER TIMEOUT when using job live stream — SSE blocks sync worker.

Files changed: docker-compose.yml; docker-compose.test.yml; SPEC.md; README.md (Gunicorn --timeout 0 for dev/docker).

Issues encountered: Gunicorn timeout killed workers holding long-lived SSE connections.

Fixes applied: --timeout 120 changed to --timeout 0 on sync workers in compose (documented).

---

Prompt 010 — Async SSE architecture (Daphne + ASGI split)

Date: 2026-04-09

Prompt: Replace sync Gunicorn-bound SSE with async JobStreamView, ASGI, Daphne; split backend (Gunicorn :8000) vs stream (Daphne :8001); nginx routes stream URL to stream service; docker-compose.test.yml aligned; EventStreamFeed only on frontend; stream tests; update SPEC AD-003 / Docker §14. No Redis/Channels.

Files changed: backend/requirements.txt (daphne); backend/config/asgi.py; base.py ASGI_APPLICATION; backend/jobs/views.py (async JobStreamView); jobs/tests/test_views.py; docker-compose.yml, docker-compose.test.yml; frontend/nginx.conf; EventStreamFeed.tsx; SPEC.md; README.md; .env.example ALLOWED_HOSTS.

Issues encountered: Occasional flake on concurrent transition test and stream connection test; DRF APIView vs django.views.View for async dispatch.

Fixes applied: JobStreamView as django.views.View with async get; Makefile test uses up -d --wait + run playwright so migrate one-shot does not tear down stack.

---

Prompt 011 — Session persistence + session gate 

Date: 2026-04-09

Prompt: Centralize session in lib/SessionContext.tsx; main.tsx QueryClient; App gates on ready; session.ts module id; sessionRefresh.ts; gate useJobs and mutations; defensive arrays; axios _sessionRetried; query defaults. No backend; no data-testid changes.

Files changed: frontend/src/lib/SessionContext.tsx; sessionRefresh.ts; session.ts; api.ts; main.tsx; App.tsx; useJobs.ts; useJobMutations.ts; SessionSync.tsx; JobList.tsx; JobHistoryPanel.tsx; JobAuditPanel.tsx; JobDetailPage.tsx; types/axios.d.ts; removed components/SessionProvider.tsx; SPEC.md §11–12.

Issues encountered: E2E count in repo is 16 vs assignment text sometimes saying 17.

Fixes applied: Session gate and refresh flow completed; tests unchanged in count.

---

Prompt 012 — Bulk operations (delete + transition)

Date: 2026-04-09

Prompt: Backend bulk_delete_jobs / bulk_transition_jobs in services.py; Bulk serializers and views; URLs jobs/bulk/delete/ and jobs/bulk/transition/; TestBulkOperations in test_views.py; frontend api hooks, JobListPanel selection, BulkActionBar, JobRow checkbox, Toast info for bulk summary; VALID_TRANSITIONS unchanged.

Files changed: backend/jobs/services.py (bulk helpers); serializers, views, urls; frontend api.ts, useJobMutations.ts, JobListPanel, BulkActionBar.tsx, JobRow, JobDetailPanel, App; tests per prompt.

Issues encountered: None beyond standard integration testing.

Fixes applied: Shipped bulk endpoints and UI with tests; pytest 66 passed in verification notes.

---

Prompt 013 — History / audit / live panel readability

Date: 2026-04-09

Prompt: Add coloring to history, audit log, and live feed; make audit and live less flat JSON and easier to read.

Files changed: JobHistoryPanel.tsx; JobAuditPanel.tsx; EventStreamFeed.tsx; related ordering and time styling follow-ups.

Issues encountered: None blocking.

Fixes applied: Card layouts, badges, before/after blocks; newest-first ordering for panels; E2E history order expectations preserved.

---

Prompt 014 — Job Details Page + Frontend Unit Tests

Date: 2026-04-09

Prompt: Add Vitest + RTL (pinned versions), `frontend-test` / `check-all` Makefile targets, `BrowserRouter` routes `/` → `App`, `/jobs/:id` → `JobStandalonePage` (ToastProvider, SessionGate, SessionSync, full job UI + tabs), external-link buttons on `JobRow` and `JobDetailPanel`, optional `onRemove` on `ConditionChip`, `ErrorBoundary` shows message + Reload, unit tests for listed components + `handlers.ts` factories; do not change backend, Playwright files, or existing `data-testid` values; verify backend pytest, frontend test/typecheck/build, `make test`.

Files changed: `frontend/package.json`, `package-lock.json`, `vite.config.ts`, `tsconfig.json`, `src/test/setup.ts`, `src/test/mocks/handlers.ts`, `src/main.tsx`, `src/pages/JobStandalonePage.tsx`, `src/App.tsx`, `src/components/JobListPanel.tsx`, `src/components/JobVirtualList.tsx`, `src/components/JobRow.tsx`, `src/components/JobDetailPanel.tsx`, `src/components/ConditionChip.tsx`, `src/components/ErrorBoundary.tsx`, `src/components/*.test.tsx` (six files), `Makefile`, `SPEC.md`, `PROMPTS.md`.

Issues encountered: Duplicated data-testids when both list row and detail panel rendered the same job (after create/select) broke strict Playwright locators; fixed by hiding row condition chips and row delete when isDetailSelected so each test id is unique without changing test ids or E2E sources.

Fixes applied: JobRow defers chips/delete to the detail panel when that job is selected; SessionSync on standalone page; CreateJobForm Enter test implemented via fireEvent.submit to avoid act warnings.

---

Prompt 015 — List/detail ~⅓–⅔ split + theme contrast

Date: 2026-04-09

Prompt: Widen job list vs detail (~1/3–2/3), reduce cramped / jumping list rows; improve control colors vs background.

Files changed: `frontend/src/index.css` (palette, `--control-bg` / `--control-border`, scrollbars), `App.tsx` (`min-w-0`), `JobListPanel.tsx` (33% width, min/max caps), `JobDetailPanel.tsx` (`flex-1 min-w-0`), `JobVirtualList.tsx` (`ROW_H` 64, skeleton `h-16`), `JobRow.tsx` (fixed `h-16`, horizontal chip scroller), `FilterBar.tsx`, `CreateJobForm.tsx`, `SPEC.md` §11.

Issues encountered: Virtual list used 56px rows while condition chips could wrap; row height now matches virtualizer and chips scroll horizontally.

Fixes applied: CSS variables for clearer text and borders; form controls use dedicated control tokens.

---

Prompt 016 — Bulk bar always visible + themed scrollbars

Date: 2026-04-09

Prompt: Bulk operations row always visible with zero state “0 Selected”; condition/tab scrollbars should match dark UI (single gray thumb).

Files changed: `JobListPanel.tsx` (always render `BulkActionBar`), `BulkActionBar.tsx` (label `N Selected`, disable Clear / transition / delete when count 0; transition select uses control tokens), `index.css` (`.scrollbar-app`), `JobDetailPanel.tsx`, `JobStandalonePage.tsx`, `JobRow.tsx`, `JobVirtualList.tsx` (apply class on scroll regions).

---

Prompt 017 — Condition filter: none, OR multi, API + UI

Date: 2026-04-09

Prompt: Add condition filtering so users can omit condition filter (all jobs), filter jobs with no active conditions (`none`), single condition, or comma-separated OR; update FilterBar options; document in SPEC; backend tests.

Files changed: `backend/jobs/views.py` (`condition=none` via `~Exists`, comma OR, invalid → 400), `backend/jobs/tests/test_views.py`, `frontend/src/components/FilterBar.tsx`, `frontend/src/__tests__/components/FilterBar.test.tsx`, `SPEC.md` (GET `/api/v1/jobs/` `condition` param).

Issues encountered: None.

Fixes applied: N/A.

---

Prompt 018 — E2E stability: wait for job POST before row assertion

Date: 2026-04-09

Prompt: Analyze e2e tests running them and fixing errors generated while making changes.

Files changed: `e2e/tests/helpers.ts` (`createJob` awaits `POST /api/v1/jobs` with `201` before `getJobRowByName`; row visibility timeout 15s).

Issues encountered: `audit-log` second test flaky — `getJobRowByName` timed out at 10s after `resetDb` + create; race: row appeared only after React Query refetch following POST.

Fixes applied: `page.waitForResponse` for successful create; longer `expect` timeout for job rows.

---

Prompt 019 — API routes: `/api/` only; GET/PATCH/DELETE on `jobs/<id>/`

Date: 2026-04-09

Prompt: Update API routes to take-home spec: `GET/POST /api/jobs/`, `GET/PATCH/DELETE /api/jobs/<id>/` (no `/v1/`, no `/transition/` or `/delete/` subpaths).

Files changed: `backend/config/urls.py`, `backend/jobs/urls.py`, `backend/jobs/views.py` (merged `JobTransitionView` + `JobDeleteView` into `JobDetailView`), `backend/jobs/middleware/rate_limit.py`, `backend/jobs/tests/test_views.py`, `frontend/src/lib/api.ts`, `frontend/src/lib/sessionRefresh.ts`, `frontend/src/components/EventStreamFeed.tsx`, `frontend/nginx.conf`, `e2e/global-setup.ts`, `e2e/tests/helpers.ts`, `e2e/tests/sse-stream.spec.ts`, `e2e/tests/lifecycle-transitions.spec.ts`, `SPEC.md`, `README.md`, `.env.example`, `backend/config/settings/production.py`, `.cursor/rules/backend.md`, `.cursor/rules/general.md`, `.cursor/rules/frontend.md`, `PROMPTS.md`.

Issues encountered: None.

Fixes applied: N/A.

---

Prompt 020 — Fix `/api/schema/` (drf-spectacular)

Date: 2026-04-09

Prompt: Fix `/api/schema/` returning errors: (1) add `DEFAULT_SCHEMA_CLASS` in `REST_FRAMEWORK`, (2) `@extend_schema_field` on four `SerializerMethodField` getters in `jobs/serializers.py`, (3) `@extend_schema(exclude=True)` on `JobStreamView` class and remove method-level decorator from async `get`.

Files changed: `backend/config/settings/base.py`, `backend/jobs/serializers.py`, `backend/jobs/views.py`, `PROMPTS.md`.

Issues encountered: None.

Fixes applied: N/A.
