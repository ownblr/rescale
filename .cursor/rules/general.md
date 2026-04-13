# Cursor Rule: General Project Rules

> Reference: SPEC.md §1, §15, §16

---

## Test-While-Building Rule (Primary Rule)

> This rule takes precedence over all others.

**After every code generation step, all existing tests must be run.**
No new feature is considered done until its tests pass.
No existing test may be broken by new code.
If a test breaks, fix it before proceeding.

Concretely:
- After generating a model: run tests.
- After generating an API view: run tests.
- After generating a React component: run tests.
- After generating a Playwright test: run the full test suite.

The final evaluation criterion is `make test` passing from a clean checkout.
Every step of development must keep this true.

---

## Monorepo Layout Rules

```
/
├── backend/         Django project (self-contained)
├── frontend/        React/Vite project (self-contained)
├── e2e/             Playwright tests only (no app code)
├── .cursor/rules/   Cursor rules (do not edit during implementation)
├── .env             Secret config (gitignored)
├── .env.example     Template for .env (committed)
├── docker-compose.yml
├── docker-compose.test.yml
├── Makefile
├── SPEC.md
└── PROMPTS.md
```

**DO:**
- Keep each service self-contained: `backend/` contains its own `requirements.txt`,
  `frontend/` contains its own `package.json`.
- Run all docker commands from the project root.
- Keep `e2e/` free of application code — tests only.

**DON'T:**
- Add shared code directories that span `backend/` and `frontend/`.
- Install host-level dependencies (all tools must run inside Docker for `make test`).
- Create additional top-level directories without updating SPEC.md and this rule file.

---

## Git Commit Message Conventions

Format: `<type>(<scope>): <subject>`

Types:
- `feat` — new feature
- `fix` — bug fix
- `refactor` — code change that is not a feature or fix
- `test` — adding or modifying tests
- `chore` — build, config, dependency changes
- `docs` — documentation only

Examples:
```
feat(backend): add Job model and initial migration
feat(frontend): implement optimistic delete with rollback
fix(backend): return 422 when Idempotency-Key header is missing
test(e2e): add job creation and status update tests
chore(docker): add health checks to all services
```

---

## .env.example Discipline

**Whenever a new environment variable is introduced anywhere in the codebase,
it must be added to `.env.example` in the same commit.**

`.env.example` format:
```bash
# Section: Service Name
VARIABLE_NAME=   # Description of what this controls
```

`.env` is gitignored. `.env.example` is committed. Never commit `.env`.

---

## PROMPTS.md Discipline

**After every AI-assisted interaction, update PROMPTS.md** with:
- Prompt number (sequential)
- Date
- The exact prompt used
- What changed (files created/modified)
- Any issues the AI got wrong
- How issues were fixed

This is required for the deliverable. The evaluator will read this.

---

## README Discipline

`README.md` must stay up to date as features are built. It must always contain:
- How to set up (copy `.env.example` to `.env`, fill in values)
- How to build (`make build`)
- How to run (`make up`)
- How to test (`make test`)
- How to stop (`make stop`)
- Performance considerations writeup (see SPEC §19)
- Prompt engineering writeup (AI usage documentation)
- Time spent estimate

---

## Security Rules

**DO:**
- Generate `SECRET_KEY` with `python -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"` and put it in `.env`.
- Use `python-decouple` to read all secrets from environment.
- Validate and sanitize all user input server-side (even if also validated client-side).

**DON'T:**
- Hardcode any secret, password, or API key in any source file.
- Commit `.env` to git.
- Use `DEBUG=True` in production Docker builds.
- Log request bodies that may contain sensitive data.

---

## Error Handling Rules

**DO:**
- Handle every error path explicitly.
- Return structured JSON error envelopes from the API (see SPEC §7).
- Show user-facing error messages in the frontend on every API failure.
- Log errors server-side with structured JSON logging (middleware handles this).

**DON'T:**
- Swallow exceptions silently (`except: pass`).
- Return raw Python tracebacks to API clients.
- Allow unhandled promise rejections in the frontend.
- Show raw error messages from the API directly to users (map to user-friendly strings).

---

## No Hardcoded Values

**DON'T:**
- Hardcode port numbers in application code (use env vars).
- Hardcode database connection strings (use `DATABASE_URL`).
- Hardcode the API base URL in frontend code (use the nginx proxy at `/api/`).
- Hardcode page sizes or rate limits (use `RATE_LIMIT_PER_MINUTE` env var and
  a Django setting).
