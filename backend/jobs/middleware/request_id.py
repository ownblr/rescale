import uuid

from django.http import HttpResponseBase


class RequestIDMiddleware:
    """Assign or propagate X-Request-ID for tracing."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        incoming = request.headers.get("X-Request-ID")
        if incoming:
            request_id = incoming.strip()
        else:
            request_id = str(uuid.uuid4())
        request.request_id = request_id
        response = self.get_response(request)
        if isinstance(response, HttpResponseBase):
            response["X-Request-ID"] = request_id
        return response
