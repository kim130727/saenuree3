from __future__ import annotations

from django.db import connection, transaction
from django.utils import timezone

from config.b2_storage import is_b2_enabled

from .models import (
    AuditLog,
    Church,
    Department,
    DocumentRevision,
    OfficeDocument,
    StorageConnection,
    StorageFolder,
)
from .permissions import can_access_department, can_edit_office_document, can_view_office_document
from .storage import StorageConflictError, get_storage_adapter

DOC_TYPE_EXTENSION_MAP = {
    OfficeDocument.DocType.HWP: (".hwp", "application/x-hwp"),
    OfficeDocument.DocType.HWPX: (".hwpx", "application/hwp+zip"),
    OfficeDocument.DocType.DOCX: (
        ".docx",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ),
    OfficeDocument.DocType.XLSX: (
        ".xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ),
    OfficeDocument.DocType.PPTX: (
        ".pptx",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ),
    OfficeDocument.DocType.PDF: (".pdf", "application/pdf"),
    OfficeDocument.DocType.MD: (".md", "text/markdown; charset=utf-8"),
    OfficeDocument.DocType.TXT: (".txt", "text/plain; charset=utf-8"),
}


def record_audit(
    *,
    actor,
    action: str,
    target_type: str,
    target_id: str = "",
    request=None,
    metadata: dict | None = None,
) -> AuditLog:
    ip = None
    if request is not None:
        forwarded = request.META.get("HTTP_X_FORWARDED_FOR")
        ip = forwarded.split(",")[0].strip() if forwarded else request.META.get("REMOTE_ADDR")
    return AuditLog.objects.create(
        actor=actor if getattr(actor, "is_authenticated", False) else None,
        action=action,
        target_type=target_type,
        target_id=str(target_id),
        ip_address=ip,
        metadata_json=metadata or {},
    )


def get_or_create_default_church() -> Church:
    church, _ = Church.objects.get_or_create(
        slug="saenuree3",
        defaults={"name": "새누리3교회"},
    )
    return church


def get_default_storage_provider() -> str:
    if is_b2_enabled():
        return "b2"
    if connection.vendor == "postgresql":
        return "database"
    return StorageConnection.Provider.LOCAL


@transaction.atomic
def create_office_document(
    *,
    user,
    title: str,
    doc_type: str = OfficeDocument.DocType.MD,
    visibility: str = OfficeDocument.Visibility.PRIVATE,
    department: Department | None = None,
    storage_folder: StorageFolder | None = None,
    content_bytes: bytes = b"",
    request=None,
) -> OfficeDocument:
    if department is not None and not can_access_department(user, department):
        raise PermissionError("해당 부서에 문서를 생성할 권한이 없습니다.")

    if visibility == OfficeDocument.Visibility.DEPARTMENT and department is None:
        raise ValueError("부서 문서는 담당 부서를 지정해야 합니다.")

    ext, mime_type = DOC_TYPE_EXTENSION_MAP.get(doc_type, (".txt", "application/octet-stream"))
    filename = title if title.lower().endswith(ext) else f"{title}{ext}"

    provider = get_default_storage_provider()
    folder_id = storage_folder.external_folder_id if storage_folder else f"user_{user.id}"
    adapter = get_storage_adapter(provider)
    meta = adapter.create(
        name=filename,
        content=content_bytes,
        mime_type=mime_type,
        folder_id=folder_id,
    )

    doc = OfficeDocument.objects.create(
        title=title.strip(),
        doc_type=doc_type,
        mime_type=mime_type,
        visibility=visibility,
        created_by=user,
        department=department,
        storage_provider=provider,
        storage_folder=storage_folder,
        external_file_id=meta.file_id,
        file_size=meta.size,
        content_sha256=meta.sha256,
        remote_etag=meta.etag,
        sync_status=OfficeDocument.SyncStatus.SYNCED,
        version=1,
        last_opened_at=timezone.now(),
    )

    DocumentRevision.objects.create(
        document=doc,
        version_number=1,
        created_by=user,
        content_sha256=meta.sha256,
        file_size=meta.size,
        external_revision_id=meta.etag,
        note="초기 문서 생성",
    )

    record_audit(
        actor=user,
        action="DOCUMENT_CREATE",
        target_type="OfficeDocument",
        target_id=str(doc.id),
        request=request,
        metadata={"doc_type": doc.doc_type, "visibility": doc.visibility},
    )
    return doc


@transaction.atomic
def update_office_document_content(
    *,
    user,
    doc: OfficeDocument,
    content_bytes: bytes | None = None,
    title: str | None = None,
    is_starred: bool | None = None,
    expected_etag: str | None = None,
    note: str = "",
    request=None,
) -> OfficeDocument:
    if not can_edit_office_document(user, doc):
        raise PermissionError("문서를 수정할 권한이 없습니다.")

    updated_fields: list[str] = []

    if title is not None and title.strip():
        doc.title = title.strip()
        updated_fields.append("title")

    if is_starred is not None:
        doc.is_starred = bool(is_starred)
        updated_fields.append("is_starred")

    if content_bytes is not None:
        adapter = get_storage_adapter(doc.storage_provider)
        try:
            meta = adapter.update(
                file_id=doc.external_file_id,
                content=content_bytes,
                expected_etag=expected_etag,
            )
        except StorageConflictError:
            doc.sync_status = OfficeDocument.SyncStatus.CONFLICT
            doc.save(update_fields=["sync_status", "updated_at"])
            raise

        doc.file_size = meta.size
        doc.content_sha256 = meta.sha256
        doc.remote_etag = meta.etag
        doc.sync_status = OfficeDocument.SyncStatus.SYNCED
        doc.version += 1
        doc.last_opened_at = timezone.now()
        updated_fields.extend(
            [
                "file_size",
                "content_sha256",
                "remote_etag",
                "sync_status",
                "version",
                "last_opened_at",
            ]
        )

        DocumentRevision.objects.create(
            document=doc,
            version_number=doc.version,
            created_by=user,
            content_sha256=meta.sha256,
            file_size=meta.size,
            external_revision_id=meta.etag,
            note=note[:300] if note else "문서 수정 저장",
        )

    if updated_fields:
        doc.save(update_fields=list(set(updated_fields + ["updated_at"])))
        record_audit(
            actor=user,
            action="DOCUMENT_UPDATE",
            target_type="OfficeDocument",
            target_id=str(doc.id),
            request=request,
            metadata={"version": doc.version, "fields": updated_fields},
        )
    return doc


def read_office_document_bytes(*, user, doc: OfficeDocument, request=None) -> bytes:
    if not can_view_office_document(user, doc):
        raise PermissionError("문서를 열람할 권한이 없습니다.")
    adapter = get_storage_adapter(doc.storage_provider)
    data = adapter.download(doc.external_file_id)
    doc.last_opened_at = timezone.now()
    doc.save(update_fields=["last_opened_at"])
    record_audit(
        actor=user,
        action="DOCUMENT_READ",
        target_type="OfficeDocument",
        target_id=str(doc.id),
        request=request,
    )
    return data
