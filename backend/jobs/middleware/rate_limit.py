import time

from django.conf import settings
from django.core.cache import cache
from django.http import JsonResponse


WINDOW_SECONDS = 60
LIMIT = 60
CACHE_TTL = 70


class RateLimitMiddleware:
    """Fixed-window rate limit per session key using Django cache."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if not getattr(settings, "RATE_LIMIT_ENABLED", True):
            return self.get_response(request)
        if self._is_exempt(request):
            return self.get_response(request)

        session_key = getattr(request.session, "session_key", None)
        if not session_key:
            return self.get_response(request)

        now = time.time()
        window_start = int(now // WINDOW_SECONDS)
        cache_key = f"rl:{session_key}:{window_start}"

        if cache.add(cache_key, 0, CACHE_TTL):
            pass
        count = cache.incr(cache_key)

        if count > LIMIT:
            next_boundary = (window_start + 1) * WINDOW_SECONDS
            retry_after = max(1, int(next_boundary - now))
            body = {
                "error": {
                    "code": "RATE_LIMITED",
                    "message": "Too many requests for this session.",
                    "details": {
                        "limit": LIMIT,
                        "window_seconds": WINDOW_SECONDS,
                        "retry_after": retry_after,
                    },
                }
            }
            response = JsonResponse(body, status=429)
            response["Retry-After"] = str(retry_after)
            return response

        return self.get_response(request)

    def _is_exempt(self, request) -> bool:
        path = request.path
        if path == "/health/" or path.startswith("/health/"):
            return True
        if path == "/api/session/" or path.startswith("/api/session/"):
            return True
        if "/stream/" in path:
            return True
        return False
