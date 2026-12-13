from __future__ import annotations

import os

from django.http import HttpResponse


class SimpleCorsMiddleware:
    """
    Cloudflare Pages 등 분리된 프론트엔드 도메인(FRONTEND_ORIGINS)에서
    Django API(/api/v1/...) 호출 시 CORS 헤더와 프리플라이트(OPTIONS)를 처리한다.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def _allowed_origins(self) -> set[str]:
        raw = os.getenv("FRONTEND_ORIGINS", "")
        return {o.strip().rstrip("/") for o in raw.split(",") if o.strip()}

    def __call__(self, request):
        origin = (request.headers.get("Origin") or "").rstrip("/")
        allowed = self._allowed_origins()
        is_allowed = bool(origin and origin in allowed)

        if request.method == "OPTIONS" and request.path.startswith("/api/") and is_allowed:
            response = HttpResponse(status=204)
        else:
            response = self.get_response(request)

        if is_allowed and request.path.startswith("/api/"):
            response["Access-Control-Allow-Origin"] = origin
            response["Access-Control-Allow-Credentials"] = "true"
            response["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
            response["Access-Control-Allow-Headers"] = (
                "Content-Type, X-CSRFToken, X-Expected-ETag, X-Save-Note"
            )
            response["Access-Control-Expose-Headers"] = "ETag, X-Document-Version"
            response["Vary"] = "Origin"
        return response
