from __future__ import annotations

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.db import transaction
from django.utils import timezone

from approvals.models import Document as ApprovalDocument
from approvals.services import (
    approve_or_consult,
    create_document_with_lines_and_files,
    redraft_document,
    reject,
    withdraw_document,
)

from .models import DocumentRevision, DocumentSubmission, OfficeDocument
from .permissions import can_edit_office_document, is_workspace_admin
from .services import DOC_TYPE_EXTENSION_MAP, read_office_document_bytes, record_audit
from .template_engine import resolve_field_bindings

User = get_user_model()


def sync_submission_status_from_approval(sub: DocumentSubmission) -> DocumentSubmission:
    """
    연결된 기존 eapproval.Document 상태를 DocumentSubmission.status에 동기화한다.
    기존 approvals.Document 상태(DRAFT/SUBMITTED/IN_PROGRESS/REJECTED/COMPLETED)를
    단일 진실 원천(Single Source of Truth)으로 존중한다.
    """
    if not sub.approval_document_id:
        return sub

    approval_status = sub.approval_document.status
    mapping = {
        ApprovalDocument.Status.DRAFT: DocumentSubmission.Status.DRAFT,
        ApprovalDocument.Status.SUBMITTED: DocumentSubmission.Status.SUBMITTED,
        ApprovalDocument.Status.IN_PROGRESS: DocumentSubmission.Status.SUBMITTED,
        ApprovalDocument.Status.REJECTED: DocumentSubmission.Status.REJECTED,
        ApprovalDocument.Status.COMPLETED: DocumentSubmission.Status.APPROVED,
    }
    target = mapping.get(approval_status)
    if target and sub.status != target:
        sub.status = target
        sub.save(update_fields=["status", "updated_at"])
    return sub


def _resolve_users(user_ids: list[int] | None) -> list:
    if not user_ids:
        return []
    users_by_id = User.objects.in_bulk(user_ids)
    return [users_by_id[uid] for uid in user_ids if uid in users_by_id]


def _build_approval_content_from_submission(sub: DocumentSubmission) -> str:
    tv = sub.template_version
    tpl = tv.template
    bindings = resolve_field_bindings(tv.bindings_json, sub.data_json)
    lines = [
        f"[템플릿] {tpl.name} (v{tv.version_number})",
        f"[제출 ID] #{sub.id}",
        "",
    ]
    for label, value in bindings.items():
        lines.append(f"- {label}: {value}")
    if sub.office_document_id:
        lines.append("")
        lines.append(
            f"[연결 문서] {sub.office_document.title} (v{sub.office_document.version}, SHA-256: {sub.office_document.content_sha256[:16]})"
        )
    return "\n".join(lines)


@transaction.atomic
def submit_submission_for_approval(
    *,
    user,
    sub: DocumentSubmission,
    consultant_ids: list[int] | None = None,
    approver_ids: list[int] | None = None,
    receiver_ids: list[int] | None = None,
    title: str | None = None,
    extra_note: str = "",
    request=None,
) -> tuple[ApprovalDocument, DocumentRevision | None]:
    if sub.created_by_id != user.id and not is_workspace_admin(user):
        raise PermissionError("결재 상신 권한이 없습니다.")

    sync_submission_status_from_approval(sub)
    if sub.status == DocumentSubmission.Status.APPROVED:
        raise ValueError("이미 최종 승인된 제출물은 다시 상신할 수 없습니다. 신규 버전으로 작성하세요.")
    if sub.status == DocumentSubmission.Status.SUBMITTED and sub.approval_document_id:
        raise ValueError("이미 결재 진행 중인 제출물입니다.")

    default_line = sub.template_version.template.default_approval_line_json or {}
    consultants = _resolve_users(
        consultant_ids if consultant_ids is not None else default_line.get("consultants", [])
    )
    approvers = _resolve_users(
        approver_ids if approver_ids is not None else default_line.get("approvers", [])
    )
    receivers = _resolve_users(
        receiver_ids if receiver_ids is not None else default_line.get("receivers", [])
    )

    if not consultants and not approvers:
        raise ValueError("최소 1명 이상의 협의자 또는 결재자를 지정해야 합니다.")

    doc_title = (title or sub.title).strip()
    content_text = _build_approval_content_from_submission(sub)
    if extra_note.strip():
        content_text = f"{content_text}\n\n[기안 메모]\n{extra_note.strip()}"

    # 결재 상신 시점의 원본 파일 바이트 및 해시 고정 (결재 중 원본 수정과 격리)
    frozen_files = []
    office_doc = sub.office_document
    frozen_sha256 = ""
    frozen_size = 0
    if office_doc and not office_doc.is_deleted:
        raw_bytes = read_office_document_bytes(user=user, doc=office_doc, request=request)
        frozen_sha256 = office_doc.content_sha256
        frozen_size = len(raw_bytes)
        if raw_bytes:
            ext, _ = DOC_TYPE_EXTENSION_MAP.get(office_doc.doc_type, (".bin", "application/octet-stream"))
            fname = f"{office_doc.title}_v{office_doc.version}{ext}"
            frozen_files.append(ContentFile(raw_bytes, name=fname))

    approval_doc = create_document_with_lines_and_files(
        creator=user,
        title=doc_title,
        content=content_text,
        consultants=consultants,
        approvers=approvers,
        receivers=receivers,
        files=frozen_files,
        request=request,
    )

    snapshot_payload = {
        "submission_id": sub.id,
        "template_id": sub.template_version.template_id,
        "template_version_id": sub.template_version_id,
        "template_version_number": sub.template_version.version_number,
        "data_json": sub.data_json,
        "field_bindings": resolve_field_bindings(sub.template_version.bindings_json, sub.data_json),
        "approval_document_id": approval_doc.id,
        "office_document_version": office_doc.version if office_doc else None,
        "content_sha256": frozen_sha256,
        "submitted_at": timezone.now().isoformat(),
    }

    snapshot_rev: DocumentRevision | None = None
    if office_doc and not office_doc.is_deleted:
        next_ver = (office_doc.revisions.order_by("-version_number").first().version_number + 1) if office_doc.revisions.exists() else 1
        snapshot_rev = DocumentRevision.objects.create(
            document=office_doc,
            version_number=next_ver,
            created_by=user,
            content_sha256=frozen_sha256 or "empty",
            file_size=frozen_size,
            external_revision_id=office_doc.remote_etag,
            is_approval_snapshot=True,
            snapshot_json=snapshot_payload,
            note=f"전자결재 상신 스냅샷 (결재문서 #{approval_doc.id})",
        )
        office_doc.approval_document = approval_doc
        office_doc.version = max(office_doc.version, next_ver)
        office_doc.save(update_fields=["approval_document", "version", "updated_at"])

    sub.approval_document = approval_doc
    sub.status = (
        DocumentSubmission.Status.APPROVED
        if approval_doc.status == ApprovalDocument.Status.COMPLETED
        else DocumentSubmission.Status.SUBMITTED
    )
    sub.save(update_fields=["approval_document", "status", "updated_at"])

    record_audit(
        actor=user,
        action="APPROVAL_SUBMIT_FROM_SUBMISSION",
        target_type="DocumentSubmission",
        target_id=str(sub.id),
        request=request,
        metadata={
            "approval_document_id": approval_doc.id,
            "snapshot_revision_id": snapshot_rev.id if snapshot_rev else None,
            "content_sha256": frozen_sha256,
        },
    )
    return approval_doc, snapshot_rev


@transaction.atomic
def submit_office_document_for_approval(
    *,
    user,
    office_doc: OfficeDocument,
    consultant_ids: list[int] | None = None,
    approver_ids: list[int] | None = None,
    receiver_ids: list[int] | None = None,
    title: str | None = None,
    content: str = "",
    request=None,
) -> tuple[ApprovalDocument, DocumentRevision]:
    if not can_edit_office_document(user, office_doc):
        raise PermissionError("문서 결재 상신 권한이 없습니다.")

    consultants = _resolve_users(consultant_ids)
    approvers = _resolve_users(approver_ids)
    receivers = _resolve_users(receiver_ids)
    if not consultants and not approvers:
        raise ValueError("최소 1명 이상의 협의자 또는 결재자를 지정해야 합니다.")

    raw_bytes = read_office_document_bytes(user=user, doc=office_doc, request=request)
    frozen_files = []
    if raw_bytes:
        ext, _ = DOC_TYPE_EXTENSION_MAP.get(office_doc.doc_type, (".bin", "application/octet-stream"))
        frozen_files.append(ContentFile(raw_bytes, name=f"{office_doc.title}_v{office_doc.version}{ext}"))

    doc_title = (title or office_doc.title).strip()
    body = content.strip() or f"오피스 문서 결재 상신: {office_doc.title} ({office_doc.doc_type}, v{office_doc.version})"

    approval_doc = create_document_with_lines_and_files(
        creator=user,
        title=doc_title,
        content=body,
        consultants=consultants,
        approvers=approvers,
        receivers=receivers,
        files=frozen_files,
        request=request,
    )

    next_ver = (office_doc.revisions.order_by("-version_number").first().version_number + 1) if office_doc.revisions.exists() else 1
    snapshot_rev = DocumentRevision.objects.create(
        document=office_doc,
        version_number=next_ver,
        created_by=user,
        content_sha256=office_doc.content_sha256 or "empty",
        file_size=len(raw_bytes),
        external_revision_id=office_doc.remote_etag,
        is_approval_snapshot=True,
        snapshot_json={
            "approval_document_id": approval_doc.id,
            "office_document_id": office_doc.id,
            "office_document_version": office_doc.version,
            "content_sha256": office_doc.content_sha256,
            "submitted_at": timezone.now().isoformat(),
        },
        note=f"오피스 문서 결재 상신 스냅샷 (결재문서 #{approval_doc.id})",
    )
    office_doc.approval_document = approval_doc
    office_doc.version = max(office_doc.version, next_ver)
    office_doc.save(update_fields=["approval_document", "version", "updated_at"])

    record_audit(
        actor=user,
        action="APPROVAL_SUBMIT_FROM_DOCUMENT",
        target_type="OfficeDocument",
        target_id=str(office_doc.id),
        request=request,
        metadata={
            "approval_document_id": approval_doc.id,
            "snapshot_revision_id": snapshot_rev.id,
            "content_sha256": office_doc.content_sha256,
        },
    )
    return approval_doc, snapshot_rev


@transaction.atomic
def act_on_approval_and_sync(
    *,
    user,
    approval_doc: ApprovalDocument,
    action: str,
    comment: str = "",
    request=None,
) -> ApprovalDocument:
    if action == "approve":
        approval_doc = approve_or_consult(doc=approval_doc, actor=user, comment=comment, request=request)
    elif action == "reject":
        approval_doc = reject(doc=approval_doc, actor=user, comment=comment, request=request)
    elif action == "withdraw":
        approval_doc = withdraw_document(doc=approval_doc, actor=user)
    elif action == "redraft":
        approval_doc = redraft_document(doc=approval_doc, actor=user, request=request)
    else:
        raise ValueError("지원하지 않는 결재 액션입니다. (approve, reject, withdraw, redraft)")

    # 연결된 모든 DocumentSubmission 상태 동기화
    for sub in approval_doc.template_submissions.all():
        sync_submission_status_from_approval(sub)

    record_audit(
        actor=user,
        action=f"APPROVAL_{action.upper()}",
        target_type="ApprovalDocument",
        target_id=str(approval_doc.id),
        request=request,
        metadata={"status": approval_doc.status, "comment": comment[:200]},
    )
    return approval_doc
