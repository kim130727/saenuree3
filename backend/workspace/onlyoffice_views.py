from __future__ import annotations

import hashlib
import hmac
import json
import os
import time
import urllib.parse
import urllib.request

from django.conf import settings
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_http_methods

from .api_views import _user_display_name, api_login_required
from .models import OfficeDocument
from .permissions import can_edit_office_document, can_view_office_document
from .services import record_audit, update_office_document_content

ONLYOFFICE_DOC_TYPE_MAP = {
    OfficeDocument.DocType.DOCX: ("word", "docx"),
    OfficeDocument.DocType.XLSX: ("cell", "xlsx"),
    OfficeDocument.DocType.PPTX: ("slide", "pptx"),
    OfficeDocument.DocType.PDF: ("pdf", "pdf"),
}


ONLYOFFICE_CALLBACK_DEFAULT_TTL_SECONDS = 60 * 60 * 8  # 8 hours


def is_onlyoffice_configured() -> bool:
    return bool((os.getenv("ONLYOFFICE_SERVER_URL") or "").strip())


def _callback_signing_secret() -> bytes:
    secret = (os.getenv("ONLYOFFICE_JWT_SECRET") or settings.SECRET_KEY or "").strip()
    return secret.encode("utf-8")


def _callback_ttl_seconds() -> int:
    raw = (os.getenv("ONLYOFFICE_CALLBACK_TTL_SECONDS") or "").strip()
    if raw.isdigit() and int(raw) > 0:
        return int(raw)
    return ONLYOFFICE_CALLBACK_DEFAULT_TTL_SECONDS


def _sign_callback_token(doc_id: int, user_id: int, exp: int) -> str:
    msg = f"{doc_id}:{user_id}:{exp}".encode("utf-8")
    return hmac.new(_callback_signing_secret(), msg, hashlib.sha256).hexdigest()


def _is_allowed_onlyoffice_url(download_url: str, server_url: str) -> bool:
    try:
        parsed_download = urllib.parse.urlparse(str(download_url).strip())
        parsed_server = urllib.parse.urlparse(str(server_url).strip())
    except ValueError:
        return False

    if parsed_server.scheme not in {"http", "https"} or not parsed_server.netloc:
        return False
    if parsed_download.scheme != parsed_server.scheme:
        return False
    if parsed_download.netloc.lower() != parsed_server.netloc.lower():
        return False
    if parsed_download.username is not None or parsed_download.password is not None:
        return False

    server_path = parsed_server.path.rstrip("/")
    if server_path:
        dl_path = parsed_download.path or ""
        if dl_path != server_path and not dl_path.startswith(f"{server_path}/"):
            return False
    return True


def _download_onlyoffice_bytes(download_url: str, server_url: str) -> bytes:
    class _SameOriginRedirectHandler(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            resolved = urllib.parse.urljoin(req.full_url, newurl)
            if not _is_allowed_onlyoffice_url(resolved, server_url):
                raise ValueError("Cross-origin redirect blocked")
            return super().redirect_request(req, fp, code, msg, headers, resolved)

    opener = urllib.request.build_opener(_SameOriginRedirectHandler)
    with opener.open(download_url, timeout=15) as resp:
        return resp.read()


@require_GET
@api_login_required
def api_onlyoffice_config(request, doc_id: int):
    """
    ONLYOFFICE DocumentServer 연동 설정 반환 (AGPL 소스 비결합, 외부 API 어댑터).
    ONLYOFFICE_SERVER_URL 미설정 시 configured=False를 반환해 브라우저 내장 편집기로 안전하게 폴백한다.
    """
    doc = get_object_or_404(OfficeDocument, pk=doc_id, is_deleted=False)
    if not can_view_office_document(request.user, doc):
        return JsonResponse({"detail": "문서 열람 권한이 없습니다."}, status=403)

    server_url = (os.getenv("ONLYOFFICE_SERVER_URL") or "").strip().rstrip("/")
    if not server_url:
        return JsonResponse(
            {
                "configured": False,
                "detail": "ONLYOFFICE_SERVER_URL이 설정되지 않아 브라우저 내장 OOXML 편집기를 사용합니다.",
            }
        )

    mapping = ONLYOFFICE_DOC_TYPE_MAP.get(doc.doc_type)
    if not mapping:
        return JsonResponse({"configured": False, "detail": f"ONLYOFFICE 미지원 형식: {doc.doc_type}"}, status=400)

    oo_doc_type, file_ext = mapping
    can_edit = can_edit_office_document(request.user, doc)
    base_url = (os.getenv("SITE_BASE_URL") or request.build_absolute_uri("/").rstrip("/")).rstrip("/")
    cb_exp = int(time.time()) + _callback_ttl_seconds()
    cb_token = _sign_callback_token(doc.id, request.user.id, cb_exp)

    config = {
        "documentType": oo_doc_type,
        "document": {
            "fileType": file_ext,
            "key": f"cw-{doc.id}-v{doc.version}-{(doc.content_sha256 or 'new')[:12]}",
            "title": f"{doc.title}.{file_ext}",
            "url": f"{base_url}/api/v1/documents/{doc.id}/content/",
            "permissions": {
                "edit": can_edit,
                "download": True,
                "print": True,
                "review": can_edit,
            },
        },
        "editorConfig": {
            "mode": "edit" if can_edit else "view",
            "lang": "ko",
            "callbackUrl": f"{base_url}/api/v1/office/onlyoffice/{doc.id}/callback/?uid={request.user.id}&exp={cb_exp}&sig={cb_token}",
            "user": {
                "id": str(request.user.id),
                "name": _user_display_name(request.user),
            },
        },
    }
    return JsonResponse(
        {
            "configured": True,
            "server_url": server_url,
            "script_url": f"{server_url}/web-apps/apps/api/documents/api.js",
            "config": config,
        }
    )


@csrf_exempt
@require_http_methods(["POST"])
def api_onlyoffice_callback(request, doc_id: int):
    """
    ONLYOFFICE DocumentServer 저장 콜백 엔드포인트.
    HMAC 서명(sig)을 검증한 뒤 status 2(저장 준비) 또는 6(강제 저장)일 때만 문서를 갱신한다.
    """
    if not is_onlyoffice_configured():
        return JsonResponse({"error": 1, "detail": "ONLYOFFICE가 활성화되지 않았습니다."}, status=400)

    uid_raw = request.GET.get("uid") or ""
    exp_raw = request.GET.get("exp") or ""
    sig = request.GET.get("sig") or ""
    if not uid_raw.isdigit() or not exp_raw.isdigit():
        return JsonResponse({"error": 1, "detail": "유효하지 않은 콜백 매개변수"}, status=403)

    exp = int(exp_raw)
    if exp < int(time.time()):
        return JsonResponse({"error": 1, "detail": "콜백 서명이 만료되었습니다."}, status=403)

    expected = _sign_callback_token(doc_id, int(uid_raw), exp)
    if not hmac.compare_digest(expected, sig):
        return JsonResponse({"error": 1, "detail": "콜백 서명 검증 실패"}, status=403)

    try:
        payload = json.loads(request.body.decode("utf-8")) if request.body else {}
    except (UnicodeDecodeError, json.JSONDecodeError):
        return JsonResponse({"error": 1, "detail": "JSON 파싱 실패"}, status=400)

    status_code = payload.get("status")
    download_url = payload.get("url")
    if status_code in {2, 6} and download_url:
        # 보안: 설정된 ONLYOFFICE_SERVER_URL 호스트(scheme + netloc + 경로 접두사)에서 온 URL만 허용 (SSRF 방지)
        server_url = (os.getenv("ONLYOFFICE_SERVER_URL") or "").strip().rstrip("/")
        if not _is_allowed_onlyoffice_url(str(download_url), server_url):
            return JsonResponse({"error": 1, "detail": "허용되지 않은 다운로드 출처"}, status=403)

        doc = get_object_or_404(OfficeDocument, pk=doc_id, is_deleted=False)
        from django.contrib.auth import get_user_model

        actor = get_object_or_404(get_user_model(), pk=int(uid_raw))
        if not can_edit_office_document(actor, doc):
            return JsonResponse({"error": 1, "detail": "문서 편집 권한이 없습니다."}, status=403)

        try:
            new_bytes = _download_onlyoffice_bytes(str(download_url), server_url)
        except ValueError:
            return JsonResponse({"error": 1, "detail": "허용되지 않은 리다이렉트 출처"}, status=403)
        update_office_document_content(
            user=actor,
            doc=doc,
            content_bytes=new_bytes,
            note="ONLYOFFICE DocumentServer 저장 콜백",
            request=request,
        )
        record_audit(
            actor=actor,
            action="ONLYOFFICE_CALLBACK_SAVE",
            target_type="OfficeDocument",
            target_id=str(doc.id),
            request=request,
        )

    return JsonResponse({"error": 0})
