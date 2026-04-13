# Cursor Rule: Docker & Infrastructure

> Reference: SPEC.md §14, §15, §16

---

## Test-While-Building Rule

**After every code generation step, all existing tests must be run.**
No new feature is considered done until its tests pass.
No existing test may be broken by new code.
If a test breaks, fix it before proceeding.

---

## Multi-Stage Dockerfile Rules

Every Dockerfile must be multi-stage. No single-stage Dockerfiles.

### Backend Pattern

```dockerfile
# Stage 1: builder — install Python dependencies
FROM python:3.12-slim AS builder
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir --prefix=/install -r requirements.txt

# Stage 2: runtime — minimal image
FROM python:3.12-slim AS runtime
WORKDIR /app
COPY --from=builder /install /usr/local
COPY . .
RUN adduser --disabled-password --gecos '' appuser && chown -R appuser /app
USER appuser
CMD ["gunicorn", "config.wsgi:application", "--bind", "0.0.0.0:8000"]
```

### Frontend Pattern

```dockerfile
# Stage 1: builder — compile React app
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json .
RUN npm ci --frozen-lockfile
COPY . .
RUN npm run build

# Stage 2: runtime — nginx serves static files
FROM nginx:alpine AS runtime
COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
```

**DO:**
- Use `--frozen-lockfile` (npm ci) to ensure reproducible builds.
- Use `--no-cache-dir` on pip install.
- Run the app as a non-root user in the backend container.
- Pin base image versions (e.g., `python:3.12-slim`, `node:20-alpine`,
  `nginx:alpine`, `postgres:16-alpine`).

**DON'T:**
- Install dev dependencies in the runtime stage.
- Copy `.env` files into the image (use Docker Compose `env_file`).
- Use `latest` as a base image tag.

---

## Health Check Requirements

Every long-running service in `docker-compose.yml` must have a `healthcheck`.
No service without a health check may be a dependency target.

```yaml
# PostgreSQL
healthcheck:
  test: ["CMD-SHELL", "pg_isready -U $POSTGRES_USER -d $POSTGRES_DB"]
  interval: 5s
  timeout: 5s
  retries: 5
  start_period: 10s

# Django backend
healthcheck:
  test: ["CMD-SHELL", "curl -f http://localhost:8000/health/ || exit 1"]
  interval: 10s
  timeout: 5s
  retries: 5
  start_period: 30s

# nginx/frontend
healthcheck:
  test: ["CMD-SHELL", "curl -f http://localhost:80/ || exit 1"]
  interval: 10s
  timeout: 5s
  retries: 3
  start_period: 15s
```

---

## depends_on Rules

**Always** use `condition:` on `depends_on`. Never use plain `depends_on` without a condition.

```yaml
# CORRECT
backend:
  depends_on:
    db:
      condition: service_healthy
    migrate:
      condition: service_completed_successfully

# WRONG
backend:
  depends_on:
    - db
    - migrate
```

The `migrate` service must use `condition: service_completed_successfully`
(it exits after running migrations; it is not a long-running service).

---

## No Sleep Hacks

**NEVER** use `sleep` as a readiness check. This is fragile and environment-dependent.

```yaml
# FORBIDDEN
command: ["sh", "-c", "sleep 5 && gunicorn ..."]

# CORRECT - use health check conditions instead
```

If a service needs to wait for another, use Docker Compose's `depends_on`
with `condition: service_healthy`. The health check is the contract.

---

## nginx Proxy Pattern

All traffic enters through the `frontend` container on port 80. nginx routes:

```nginx
server {
    listen 80;

    # Proxy API requests to Django backend
    location /api/ {
        proxy_pass http://backend:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_read_timeout 60s;
    }

    # Serve React SPA for all other routes
    location / {
        root /usr/share/nginx/html;
        index index.html;
        try_files $uri $uri/ /index.html;
    }
}
```

**Why:** This eliminates CORS entirely. Frontend and backend share the same
origin from the browser's perspective. No CORS headers needed.

**DO:**
- Proxy `/api/` and `/health/` to the backend.
- Use `try_files ... /index.html` so React Router handles client-side routing.

**DON'T:**
- Add CORS headers to Django for production (nginx handles routing).
- Expose the backend port directly on the host in production config.

---

## Environment Variable Injection

**DO:**
- Use `env_file: .env` in `docker-compose.yml` to inject variables from `.env`.
- Never hardcode secrets (passwords, secret keys) in `docker-compose.yml`.
- Keep `.env.example` updated whenever a new variable is added.
- Use `python-decouple` in Django to read vars with defaults and type coercion.

**DON'T:**
- Commit `.env` to git (it is in `.gitignore`).
- Put secret values in `docker-compose.yml` directly.
- Use different variable names in `docker-compose.yml` vs Django settings.

---

## Volume Naming Conventions

| Volume Name     | Purpose                                |
|-----------------|----------------------------------------|
| `postgres_data` | Persistent PostgreSQL data             |

Volumes must be declared at the top-level `volumes:` key in `docker-compose.yml`.
Use named volumes (not bind mounts) for database data.

---

## docker-compose.test.yml

Overrides for testing only:
```yaml
services:
  playwright:
    build:
      context: ./e2e
    environment:
      TEST_BASE_URL: http://frontend:80
    depends_on:
      frontend:
        condition: service_healthy
    networks:
      - default
```

Run with:
```bash
docker compose -f docker-compose.yml -f docker-compose.test.yml run --rm playwright
```
