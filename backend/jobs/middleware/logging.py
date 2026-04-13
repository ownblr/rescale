import json
import logging
import re
import time

from django.http import HttpResponseBase

_TIME_HEADER_RE = re.compile(r"^([\d.]+)ms$")


class RequestLoggingMiddleware:
    """Emit one structured JSON log line per request (response time)."""

    def __init__(self, get_response):
        self.get_response = get_response
        self._logger = logging.getLogger("jobs.requests")

    def __call__(self, request):
        response = self.get_response(request)
        if not self._should_skip(request):
            self._safe_log(request, response)
        return response

    def _should_skip(self, request) -> bool:
        path = request.path
        if path == "/health/" or path.startswith("/health/"):
            return True
        if "/stream/" in path:
            return True
        return False

    def _duration_ms(self, request, response) -> float:
        header = ""
        if isinstance(response, HttpResponseBase):
            header = response.get("X-Response-Time", "") or ""
        match = _TIME_HEADER_RE.match(header.strip())
        if match:
            return float(match.group(1))
        start = getattr(request, "start_time", None)
        if start is not None:
            return (time.monotonic() - start) * 1000
        return 0.0

    def _safe_log(self, request, response) -> None:
        try:
            request_id = getattr(request, "request_id", "")
            status_code = (
                response.status_code
                if isinstance(response, HttpResponseBase)
                else 500
            )
            duration_ms = self._duration_ms(request, response)
            session_key = ""
            if hasattr(request, "session"):
                session_key = request.session.session_key or ""

            payload = {
                "request_id": request_id,
                "method": request.method,
                "path": request.path,
                "status_code": status_code,
                "duration_ms": duration_ms,
                "session_key": session_key,
            }
            if status_code >= 500:
                level = logging.ERROR
            elif status_code >= 400:
                level = logging.WARNING
            else:
                level = logging.INFO
            self._logger.log(
                level,
                json.dumps(payload, default=str),
                extra=payload,
            )
        except Exception:
            self._logger.warning(
                "request logging failed",
                exc_info=True,
            )
