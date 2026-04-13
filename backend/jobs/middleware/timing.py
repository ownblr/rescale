import time

from django.http import HttpResponseBase


class RequestTimingMiddleware:
    """Record request duration and expose X-Response-Time."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        request.start_time = time.monotonic()
        response = self.get_response(request)
        if isinstance(response, HttpResponseBase):
            start = getattr(request, "start_time", None)
            if start is not None:
                elapsed_ms = (time.monotonic() - start) * 1000
                response["X-Response-Time"] = f"{elapsed_ms:.2f}ms"
        return response
