# Cursor Rule: Security

> Reference: SPEC.md §8, §9, §10 — security is layered: CSRF protection at the
> Django middleware level, session isolation for multi-user safety, rate limiting
> to prevent abuse, and strict input validation at every API boundary.

---

## Security Layers

```
Browser
  └── HTTPS (TLS in production)
        └── nginx (no direct backend exposure)
              └── CSRF middleware (every mutating request)
                    └── Session middleware (request scoped to session)
                          └── Rate limit middleware (60 req/min per session)
                                └── DRF validation (Serializer.is_valid())
                                      └── Service layer (typed exceptions)
```

Every layer is independent. A bypass of one does not compromise the others.

---

## CSRF Protection

Django's `CsrfViewMiddleware` is active in all environments.

**How it works:**
1. `GET /api/session/` creates the session and sets the `csrftoken` cookie.
2. Every `POST`, `PATCH`, `DELETE` request must include `X-CSRFToken` header.
3. The header value must match the cookie value (Django validates this).

**Frontend rules:**
```typescript
// CORRECT — axios interceptor reads cookie and injects header
api.interceptors.request.use((config) => {
  const method = config.method ?? "";
  if (["post", "patch", "delete", "put"].includes(method)) {
    config.headers["X-CSRFToken"] = getCsrfToken();
  }
  return config;
});

// WRONG — manually setting token from localStorage (not the cookie)
config.headers["X-CSRFToken"] = localStorage.getItem("csrf_token");
```

**Backend rules:**
- Never use `@csrf_exempt` on any view except the test reset endpoint.
- Never disable `CsrfViewMiddleware` in production settings.
- The `SESSION_COOKIE_HTTPONLY = True` setting prevents JavaScript from reading the
  session cookie — this is intentional and must not be changed.

---

## Session Isolation

Each browser session is isolated. No user can read or modify jobs created in
another session.

**Rules:**
- Every queryset that reads jobs must be scoped to the current session:
  `Job.objects.filter(session_key=request.session.session_key, ...)`
- Rate limiting buckets are per session key.
- Idempotency keys are namespaced per session: `f"{session_key}:{idempotency_key}"`.
- Never use a global or shared session for testing — each test creates its own.

**Session settings (non-negotiable):**
```python
SESSION_COOKIE_HTTPONLY = True    # JS cannot read session cookie
SESSION_COOKIE_SAMESITE = "Lax"   # CSRF protection for cross-site requests
SESSION_COOKIE_AGE = 86400        # 24-hour session lifetime
SESSION_ENGINE = "django.contrib.sessions.backends.db"  # DB-backed sessions
```

Do NOT change these settings without updating SPEC.md and this file.

---

## Rate Limiting

`RateLimitMiddleware` enforces 60 requests per 60 seconds per session.

**Rules:**
- Bucket key: `rate_limit:{session_key}`.
- Window: rolling 60-second window using Django cache.
- Exempt paths: `/api/jobs/<id>/stream/` (SSE — long-lived connection, not a request).
- Response on limit exceeded: `429 Too Many Requests` with `Retry-After` header.
- Rate limit is disabled in test settings (`RATE_LIMIT_ENABLED = False`).

```python
# Correct exemption check in RateLimitMiddleware
SSE_PATH_PATTERN = re.compile(r"^/api/jobs/[^/]+/stream/$")

def process_request(self, request):
    if SSE_PATH_PATTERN.match(request.path):
        return None  # exempt
    ...
```

**Do NOT:**
- Disable rate limiting in production settings.
- Use IP-based rate limiting (the app runs behind nginx; real IPs are masked).
- Rate limit the health check endpoint (`/health/`).

---

## Input Validation

All user input must be validated at two levels: DRF serializer (backend) and Zod (frontend).

**Backend rules:**
```python
# CORRECT — validate in serializer, never in view
class TransitionSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["transition"])
    status_type = serializers.ChoiceField(choices=JobStatusType.values)
    version = serializers.IntegerField(min_value=1)
    notes = serializers.CharField(max_length=500, allow_blank=True, default="")

    def validate_status_type(self, value):
        if value not in VALID_TRANSITIONS.get(self.context["current_status"], []):
            raise serializers.ValidationError(
                f"Cannot transition from {self.context['current_status']} to {value}"
            )
        return value

# WRONG — validating in view
def patch(self, request, pk):
    if request.data.get("status_type") not in ["PENDING", "RUNNING"]:
        return Response({"error": "invalid"}, status=400)
```

**Frontend rules:**
```typescript
// CORRECT — validate at API boundary before rendering
const result = JobSchema.safeParse(response.data);
if (!result.success) {
  console.error("API contract violation:", result.error);
  throw new Error("Unexpected API response shape");
}
return result.data;

// WRONG — trust the API response blindly
return response.data as Job;
```

**Validation error responses must use the error envelope format (SPEC §7):**
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request data is invalid",
    "detail": { "status_type": ["This field is required"] }
  }
}
```

---

## Secret Management

**Rules:**
- `SECRET_KEY` must be at least 50 random characters. Generate with:
  ```bash
  python -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"
  ```
- All secrets are read via `python-decouple` with no hardcoded defaults in production.
- `.env` is gitignored. `.env.example` contains only non-secret placeholder values.
- Docker Compose uses `env_file: .env` — never hardcode secrets in `docker-compose.yml`.
- Never log `SECRET_KEY`, `POSTGRES_PASSWORD`, or any auth token.

**Environment-specific rules:**
```python
# CORRECT — fail loudly if secret is missing in production
SECRET_KEY = config("SECRET_KEY")    # raises UndefinedValueError if not set

# WRONG — silently use a weak default
SECRET_KEY = config("SECRET_KEY", default="changeme")
```

---

## SQL Injection Prevention

- Use the Django ORM exclusively. Never interpolate user input into raw SQL.
- If raw SQL is unavoidable, use parameterized queries only:
  ```python
  # CORRECT
  cursor.execute("SELECT * FROM jobs WHERE name = %s", [user_input])
  # WRONG
  cursor.execute(f"SELECT * FROM jobs WHERE name = '{user_input}'")
  ```

---

## Docker Security

- Backend container must run as a non-root user (see docker.md).
- Never copy `.env` into a Docker image.
- Never use `DEBUG=True` in any Docker image.
- `ALLOWED_HOSTS` must be explicitly set — never use `["*"]` in production.
- Backend is not exposed on the host — only nginx port 80 is published.

---

## Idempotency Key Security

Idempotency keys are scoped per session to prevent cross-session replay:

```python
cache_key = f"idempotency:{session_key}:{idempotency_key}"
```

**Rules:**
- Idempotency keys expire after 24 hours (TTL set on cache entry).
- Only cache 2xx responses — errors are not idempotent (client should retry).
- The idempotency key is provided by the client (UUID). The server does not
  generate it — the client owns the retry responsibility.
