from __future__ import annotations

import hashlib
import hmac
import json
import os
import urllib.request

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


def is_onlyoffice_configured() -> bool:
    return bool((os.getenv("ONLYOFFICE_SERVER_URL") or "").strip())


def _sign_callback_token(doc_id: int, user_id: int) -> str:
    secret = (os.getenv("ONLYOFFICE_JWT_SECRET") or os.getenv("SECRET_KEY") or "dev-onlyoffice-secret").encode("utf-8")
    msg = f"{doc_id}:{user_id}".encode("utf-8")
    return hmac.new(secret, msg, hashlib.sha256).hexdigest()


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
    cb_token = _sign_callback_token(doc.id, request.user.id)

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
            "callbackUrl": f"{base_url}/api/v1/office/onlyoffice/{doc.id}/callback/?uid={request.user.id}&sig={cb_token}",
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
    sig = request.GET.get("sig") or ""
    if not uid_raw.isdigit():
        return JsonResponse({"error": 1, "detail": "유효하지 않은 사용자 식별자"}, status=403)

    expected = _sign_callback_token(doc_id, int(uid_raw))
    if not hmac.compare_digest(expected, sig):
        return JsonResponse({"error": 1, "detail": "콜백 서명 검증 실패"}, status=403)

    try:
        payload = json.loads(request.body.decode("utf-8")) if request.body else {}
    except (UnicodeDecodeError, json.JSONDecodeError):
        return JsonResponse({"error": 1, "detail": "JSON 파싱 실패"}, status=400)

    status_code = payload.get("status")
    download_url = payload.get("url")
    if status_code in {2, 6} and download_url:
        # 보안: 설정된 ONLYOFFICE_SERVER_URL 호스트에서 온 URL만 허용 (SSRF 방지)
        server_url = (os.getenv("ONLYOFFICE_SERVER_URL") or "").strip().rstrip("/")
        if not str(download_url).startswith(server_url):
            return JsonResponse({"error": 1, "detail": "허용되지 않은 다운로드 출처"}, status=403)

        doc = get_object_or_404(OfficeDocument, pk=doc_id, is_deleted=False)
        from django.contrib.auth import get_user_model

        actor = get_object_or_404(get_user_model(), pk=int(uid_raw))
        with urllib.request.urlopen(download_url, timeout=15) as resp:
            new_bytes = resp.read()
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
