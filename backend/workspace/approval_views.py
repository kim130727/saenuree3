from __future__ import annotations

from django.contrib.auth import get_user_model
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.views.decorators.http import require_GET, require_http_methods

from approvals.models import Document as ApprovalDocument
from approvals.permissions import can_view_document, is_chair

from .api_views import _parse_json_body, _user_display_name, api_login_required
from .approval_bridge import (
    act_on_approval_and_sync,
    submit_office_document_for_approval,
    submit_submission_for_approval,
)
from .models import DocumentRevision, DocumentSubmission, OfficeDocument

User = get_user_model()


@require_GET
@api_login_required
def api_user_directory(request):
    """결재선(협의/결재/수신) 지정용 안전한 사용자 디렉터리 (개인정보 연락처/이메일 비노출)"""
    users = User.objects.filter(is_active=True).select_related("profile").prefetch_related("groups").order_by("id")
    items = []
    for u in users:
        items.append(
            {
                "id": u.id,
                "username": u.username,
                "display_name": _user_display_name(u),
                "is_chair": is_chair(u),
            }
        )
    return JsonResponse({"users": items})


@require_http_methods(["POST"])
@api_login_required
def api_submit_submission_approval(request, submission_id: int):
    sub = get_object_or_404(
        DocumentSubmission.objects.select_related(
            "template_version", "template_version__template", "office_document", "approval_document"
        ),
        pk=submission_id,
    )
    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    try:
        approval_doc, snapshot_rev = submit_submission_for_approval(
            user=request.user,
            sub=sub,
            consultant_ids=payload.get("consultants"),
            approver_ids=payload.get("approvers"),
            receiver_ids=payload.get("receivers"),
            title=payload.get("title"),
            extra_note=payload.get("note", ""),
            request=request,
        )
    except PermissionError as exc:
        return JsonResponse({"detail": str(exc)}, status=403)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    return JsonResponse(
        {
            "approval_document": {
                "id": approval_doc.id,
                "title": approval_doc.title,
                "status": approval_doc.status,
                "status_label": approval_doc.get_status_display(),
                "detail_url": f"/approvals/{approval_doc.id}/",
            },
            "snapshot": (
                {
                    "id": snapshot_rev.id,
                    "version_number": snapshot_rev.version_number,
                    "content_sha256": snapshot_rev.content_sha256,
                    "is_approval_snapshot": snapshot_rev.is_approval_snapshot,
                }
                if snapshot_rev
                else None
            ),
            "submission_status": sub.status,
        },
        status=201,
    )


@require_http_methods(["POST"])
@api_login_required
def api_submit_document_approval(request, doc_id: int):
    office_doc = get_object_or_404(OfficeDocument, pk=doc_id, is_deleted=False)
    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    try:
        approval_doc, snapshot_rev = submit_office_document_for_approval(
            user=request.user,
            office_doc=office_doc,
            consultant_ids=payload.get("consultants", []),
            approver_ids=payload.get("approvers", []),
            receiver_ids=payload.get("receivers", []),
            title=payload.get("title"),
            content=payload.get("content", ""),
            request=request,
        )
    except PermissionError as exc:
        return JsonResponse({"detail": str(exc)}, status=403)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    return JsonResponse(
        {
            "approval_document": {
                "id": approval_doc.id,
                "title": approval_doc.title,
                "status": approval_doc.status,
                "status_label": approval_doc.get_status_display(),
                "detail_url": f"/approvals/{approval_doc.id}/",
            },
            "snapshot": {
                "id": snapshot_rev.id,
                "version_number": snapshot_rev.version_number,
                "content_sha256": snapshot_rev.content_sha256,
                "is_approval_snapshot": snapshot_rev.is_approval_snapshot,
            },
        },
        status=201,
    )


@require_http_methods(["POST"])
@api_login_required
def api_approval_action(request, approval_id: int):
    approval_doc = get_object_or_404(ApprovalDocument, pk=approval_id)
    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    action = (payload.get("action") or "").strip().lower()
    comment = payload.get("comment") or ""

    try:
        updated = act_on_approval_and_sync(
            user=request.user,
            approval_doc=approval_doc,
            action=action,
            comment=comment,
            request=request,
        )
    except PermissionError as exc:
        return JsonResponse({"detail": str(exc)}, status=403)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    return JsonResponse(
        {
            "approval_document": {
                "id": updated.id,
                "title": updated.title,
                "status": updated.status,
                "status_label": updated.get_status_display(),
            }
        }
    )


@require_GET
@api_login_required
def api_approval_snapshots(request, approval_id: int):
    approval_doc = get_object_or_404(ApprovalDocument, pk=approval_id)
    if not can_view_document(request.user, approval_doc):
        return JsonResponse({"detail": "결재 문서 열람 권한이 없습니다."}, status=403)

    snapshots = DocumentRevision.objects.filter(
        is_approval_snapshot=True,
        document__approval_document_id=approval_doc.id,
    ).select_related("document", "created_by")

    return JsonResponse(
        {
            "approval_document_id": approval_doc.id,
            "status": approval_doc.status,
            "status_label": approval_doc.get_status_display(),
            "snapshots": [
                {
                    "id": rev.id,
                    "document_id": rev.document_id,
                    "document_title": rev.document.title,
                    "version_number": rev.version_number,
                    "content_sha256": rev.content_sha256,
                    "file_size": rev.file_size,
                    "snapshot_json": rev.snapshot_json,
                    "note": rev.note,
                    "created_at": rev.created_at.isoformat(),
                }
                for rev in snapshots
            ],
        }
    )
