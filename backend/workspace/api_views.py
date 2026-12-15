from __future__ import annotations

import json
from functools import wraps

from django.contrib.auth import authenticate, login, logout
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.http import HttpResponse, JsonResponse
from django.middleware.csrf import get_token
from django.shortcuts import get_object_or_404
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET, require_http_methods

from accounts.forms import SignupForm
from approvals.selectors import (
    completed_docs,
    inbox_pending,
    my_documents,
    received_docs,
    rejected_docs,
)

from .models import (
    Department,
    DepartmentMembership,
    OfficeDocument,
    StorageConnection,
    StorageFolder,
)
from .permissions import (
    can_access_department,
    can_edit_office_document,
    can_view_office_document,
    get_user_department_ids,
    get_user_roles,
    is_workspace_admin,
)
from config.b2_storage import get_active_b2_config
from .services import (
    DOC_TYPE_EXTENSION_MAP,
    create_office_document,
    get_default_storage_provider,
    get_or_create_default_church,
    read_office_document_bytes,
    record_audit,
    update_office_document_content,
)
from .storage import GoogleDriveAdapter, StorageConflictError, StorageError

MAX_UPLOAD_SIZE_BYTES = 50 * 1024 * 1024  # 50MB
EXTENSION_TO_DOC_TYPE = {
    ext.lower(): doc_type for doc_type, (ext, _mime) in DOC_TYPE_EXTENSION_MAP.items()
}


def api_login_required(view_func):
    @wraps(view_func)
    def _wrapped(request, *args, **kwargs):
        if not request.user.is_authenticated:
            return JsonResponse({"detail": "로그인이 필요합니다."}, status=401)
        return view_func(request, *args, **kwargs)

    return _wrapped


def _parse_json_body(request) -> dict:
    if not request.body:
        return {}
    try:
        return json.loads(request.body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError("올바른 JSON 형식이 아닙니다.") from exc


def _user_display_name(user) -> str:
    profile = getattr(user, "profile", None)
    if profile is not None:
        return profile.display_name()
    return user.get_full_name() or user.username


def _serialize_document(doc: OfficeDocument) -> dict:
    return {
        "id": doc.id,
        "title": doc.title,
        "doc_type": doc.doc_type,
        "doc_type_label": doc.get_doc_type_display(),
        "mime_type": doc.mime_type,
        "visibility": doc.visibility,
        "visibility_label": doc.get_visibility_display(),
        "created_by": {
            "id": doc.created_by_id,
            "username": doc.created_by.username,
            "display_name": _user_display_name(doc.created_by),
        },
        "department": (
            {"id": doc.department_id, "name": doc.department.name, "code": doc.department.code}
            if doc.department_id
            else None
        ),
        "storage_provider": doc.storage_provider,
        "storage_folder_id": doc.storage_folder_id,
        "file_size": doc.file_size,
        "content_sha256": doc.content_sha256,
        "remote_etag": doc.remote_etag,
        "sync_status": doc.sync_status,
        "version": doc.version,
        "is_starred": doc.is_starred,
        "approval_document_id": doc.approval_document_id,
        "metadata_json": doc.metadata_json,
        "last_opened_at": doc.last_opened_at.isoformat() if doc.last_opened_at else None,
        "created_at": doc.created_at.isoformat(),
        "updated_at": doc.updated_at.isoformat(),
    }


def _accessible_documents_qs(user):
    base = OfficeDocument.objects.filter(is_deleted=False).select_related(
        "created_by", "created_by__profile", "department"
    )
    if is_workspace_admin(user):
        return base
    dept_ids = get_user_department_ids(user)
    return base.filter(
        Q(created_by=user)
        | Q(visibility=OfficeDocument.Visibility.OFFICIAL)
        | Q(visibility=OfficeDocument.Visibility.DEPARTMENT, department_id__in=dept_ids)
    ).distinct()


@ensure_csrf_cookie
@require_GET
def api_me(request):
    return _session_response(request)


def _session_response(request):
    csrf_token = get_token(request)
    church = get_or_create_default_church()
    if not request.user.is_authenticated:
        return JsonResponse(
            {
                "authenticated": False,
                "csrf_token": csrf_token,
                "church": {"id": church.id, "name": church.name, "slug": church.slug},
                "user": None,
            }
        )

    memberships = list(
        DepartmentMembership.objects.filter(user=request.user, is_active=True)
        .select_related("department")
        .values("department_id", "department__name", "department__code", "role", "is_primary")
    )
    return JsonResponse(
        {
            "authenticated": True,
            "csrf_token": csrf_token,
            "church": {"id": church.id, "name": church.name, "slug": church.slug},
            "user": {
                "id": request.user.id,
                "username": request.user.username,
                "email": request.user.email,
                "display_name": _user_display_name(request.user),
                "is_superuser": request.user.is_superuser,
                "groups": list(request.user.groups.values_list("name", flat=True)),
                "roles": get_user_roles(request.user),
                "departments": memberships,
            },
        }
    )


@require_http_methods(["POST"])
def api_signup(request):
    if request.user.is_authenticated:
        return JsonResponse({"detail": "로그아웃 후 가입해 주세요."}, status=403)
    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)
    if not isinstance(payload, dict) or not all(isinstance(v, str) for v in payload.values()):
        return JsonResponse({"detail": "가입 정보를 확인해 주세요."}, status=400)
    form = SignupForm(payload)
    if not form.is_valid():
        message = " ".join(str(error) for errors in form.errors.values() for error in errors)
        return JsonResponse({"detail": message}, status=400)
    try:
        with transaction.atomic():
            form.save()
    except IntegrityError:
        return JsonResponse({"detail": "가입 정보를 다시 확인해 주세요."}, status=409)
    return JsonResponse({"ok": True}, status=201)


@require_http_methods(["POST"])
def api_login(request):
    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    username = (payload.get("username") or "").strip()
    password = payload.get("password") or ""
    user = authenticate(request, username=username, password=password)
    if user is None:
        return JsonResponse({"detail": "아이디 또는 비밀번호가 올바르지 않습니다."}, status=401)

    login(request, user)
    record_audit(actor=user, action="AUTH_LOGIN", target_type="User", target_id=str(user.id), request=request)
    return _session_response(request)


@require_http_methods(["POST"])
@api_login_required
def api_logout(request):
    record_audit(
        actor=request.user,
        action="AUTH_LOGOUT",
        target_type="User",
        target_id=str(request.user.id),
        request=request,
    )
    logout(request)
    return JsonResponse({"ok": True})


@require_GET
@api_login_required
def api_dashboard(request):
    docs_qs = _accessible_documents_qs(request.user)
    recent_docs = [_serialize_document(d) for d in docs_qs[:8]]
    starred_docs = [_serialize_document(d) for d in docs_qs.filter(is_starred=True)[:5]]

    inbox_qs = inbox_pending(request.user)
    my_qs = my_documents(request.user)
    received_qs = received_docs(request.user)
    completed_qs = completed_docs(request.user)
    rejected_qs = rejected_docs(request.user)

    drive_conn = StorageConnection.objects.filter(
        user=request.user, provider=StorageConnection.Provider.GOOGLE_DRIVE
    ).first()

    return JsonResponse(
        {
            "recent_documents": recent_docs,
            "starred_documents": starred_docs,
            "document_counts": {
                "total": docs_qs.count(),
                "mine": docs_qs.filter(created_by=request.user).count(),
                "department": docs_qs.filter(visibility=OfficeDocument.Visibility.DEPARTMENT).count(),
                "official": docs_qs.filter(visibility=OfficeDocument.Visibility.OFFICIAL).count(),
            },
            "approvals": {
                "inbox_count": inbox_qs.count(),
                "my_docs_count": my_qs.count(),
                "received_count": received_qs.count(),
                "completed_count": completed_qs.count(),
                "rejected_count": rejected_qs.count(),
                "pending_items": [
                    {
                        "id": d.id,
                        "title": d.title,
                        "status": d.status,
                        "status_label": d.get_status_display(),
                        "created_by": _user_display_name(d.created_by),
                        "updated_at": d.updated_at.isoformat(),
                        "legacy_url": f"/approvals/{d.id}/",
                    }
                    for d in inbox_qs.select_related("created_by", "created_by__profile")[:5]
                ],
            },
            "storage": {
                "google_drive_oauth_configured": GoogleDriveAdapter.is_oauth_configured(),
                "google_drive_status": drive_conn.status if drive_conn else "DISCONNECTED",
                "google_drive_email": drive_conn.account_email if drive_conn else "",
                "b2_configured": get_active_b2_config() is not None,
                "b2_bucket": get_active_b2_config().bucket if get_active_b2_config() else "",
                "default_provider": get_default_storage_provider(),
            },
        }
    )


@require_GET
@api_login_required
def api_approvals_summary(request):
    def _pack(qs):
        return [
            {
                "id": d.id,
                "title": d.title,
                "status": d.status,
                "status_label": d.get_status_display(),
                "created_by": _user_display_name(d.created_by),
                "created_at": d.created_at.isoformat(),
                "updated_at": d.updated_at.isoformat(),
                "detail_url": f"/approvals/{d.id}/",
            }
            for d in qs.select_related("created_by", "created_by__profile")[:20]
        ]

    return JsonResponse(
        {
            "inbox": _pack(inbox_pending(request.user)),
            "my_documents": _pack(my_documents(request.user)),
            "received": _pack(received_docs(request.user)),
            "completed": _pack(completed_docs(request.user)),
            "rejected": _pack(rejected_docs(request.user)),
            "legacy_links": {
                "new_document": "/approvals/new/",
                "inbox": "/approvals/inbox/",
                "docs": "/approvals/docs/",
                "received": "/approvals/received/",
                "completed": "/approvals/completed/",
                "rejected": "/approvals/rejected/",
            },
        }
    )


@require_http_methods(["GET", "POST"])
@api_login_required
def api_departments(request):
    church = get_or_create_default_church()
    if request.method == "GET":
        qs = Department.objects.filter(church=church, is_active=True)
        if not is_workspace_admin(request.user):
            dept_ids = get_user_department_ids(request.user)
            qs = qs.filter(id__in=dept_ids)
        return JsonResponse(
            {
                "departments": [
                    {
                        "id": d.id,
                        "name": d.name,
                        "code": d.code,
                        "description": d.description,
                        "parent_id": d.parent_id,
                    }
                    for d in qs
                ]
            }
        )

    if not is_workspace_admin(request.user):
        return JsonResponse({"detail": "부서 생성 권한이 없습니다."}, status=403)

    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    name = (payload.get("name") or "").strip()
    code = (payload.get("code") or "").strip()
    if not name or not code:
        return JsonResponse({"detail": "부서명(name)과 코드(code)는 필수입니다."}, status=400)

    dept, created = Department.objects.get_or_create(
        church=church,
        code=code,
        defaults={"name": name, "description": payload.get("description", "")},
    )
    if not created:
        return JsonResponse({"detail": "이미 존재하는 부서 코드입니다."}, status=409)

    record_audit(
        actor=request.user,
        action="DEPARTMENT_CREATE",
        target_type="Department",
        target_id=str(dept.id),
        request=request,
        metadata={"code": dept.code, "name": dept.name},
    )
    return JsonResponse(
        {"id": dept.id, "name": dept.name, "code": dept.code, "description": dept.description},
        status=201,
    )


@require_http_methods(["GET", "POST"])
@api_login_required
def api_storage_connections(request):
    if request.method == "GET":
        conns = StorageConnection.objects.filter(user=request.user)
        return JsonResponse(
            {
                "oauth_configured": GoogleDriveAdapter.is_oauth_configured(),
                "connections": [
                    {
                        "id": c.id,
                        "provider": c.provider,
                        "provider_label": c.get_provider_display(),
                        "ownership": c.ownership,
                        "account_email": c.account_email,
                        "oauth_scope": c.oauth_scope,
                        "status": c.status,
                        "updated_at": c.updated_at.isoformat(),
                    }
                    for c in conns
                ],
            }
        )

    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    action = payload.get("action", "connect")
    provider = payload.get("provider", StorageConnection.Provider.GOOGLE_DRIVE)
    ownership = payload.get("ownership", StorageConnection.Ownership.PERSONAL)

    if provider not in {p[0] for p in StorageConnection.Provider.choices}:
        return JsonResponse({"detail": "지원하지 않는 저장소입니다."}, status=400)

    if action == "disconnect":
        updated = StorageConnection.objects.filter(
            user=request.user, provider=provider, ownership=ownership
        ).update(
            status=StorageConnection.Status.DISCONNECTED,
            encrypted_access_token="",
            encrypted_refresh_token="",
            token_expires_at=None,
        )
        record_audit(
            actor=request.user,
            action="STORAGE_DISCONNECT",
            target_type="StorageConnection",
            target_id=provider,
            request=request,
        )
        return JsonResponse({"ok": True, "disconnected": updated})

    account_email = (payload.get("account_email") or request.user.email or "").strip()
    conn, _ = StorageConnection.objects.update_or_create(
        user=request.user,
        provider=provider,
        ownership=ownership,
        defaults={
            "account_email": account_email,
            "oauth_scope": GoogleDriveAdapter.default_scope
            if provider == StorageConnection.Provider.GOOGLE_DRIVE
            else "",
            "status": StorageConnection.Status.CONNECTED,
        },
    )
    record_audit(
        actor=request.user,
        action="STORAGE_CONNECT",
        target_type="StorageConnection",
        target_id=str(conn.id),
        request=request,
        metadata={"provider": provider, "ownership": ownership},
    )
    return JsonResponse(
        {
            "id": conn.id,
            "provider": conn.provider,
            "ownership": conn.ownership,
            "account_email": conn.account_email,
            "status": conn.status,
            "oauth_configured": GoogleDriveAdapter.is_oauth_configured(),
        },
        status=201,
    )


@require_http_methods(["GET", "POST"])
@api_login_required
def api_storage_folders(request):
    if request.method == "GET":
        dept_ids = get_user_department_ids(request.user)
        folders = StorageFolder.objects.filter(
            Q(owner=request.user) | Q(department_id__in=dept_ids)
        ).select_related("connection", "department")
        return JsonResponse(
            {
                "folders": [
                    {
                        "id": f.id,
                        "name": f.name,
                        "purpose": f.purpose,
                        "purpose_label": f.get_purpose_display(),
                        "provider": f.connection.provider,
                        "external_folder_id": f.external_folder_id,
                        "folder_path": f.folder_path,
                        "department_id": f.department_id,
                        "department_name": f.department.name if f.department_id else None,
                        "is_default": f.is_default,
                    }
                    for f in folders
                ]
            }
        )

    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    name = (payload.get("name") or "").strip()
    external_folder_id = (payload.get("external_folder_id") or "").strip()
    purpose = payload.get("purpose", StorageFolder.Purpose.PERSONAL_DEFAULT)
    provider = payload.get("provider", StorageConnection.Provider.LOCAL)
    if not name or not external_folder_id:
        return JsonResponse({"detail": "폴더명(name)과 폴더 ID(external_folder_id)는 필수입니다."}, status=400)

    department = None
    if payload.get("department_id"):
        department = get_object_or_404(Department, pk=payload["department_id"])
        if not can_access_department(request.user, department):
            return JsonResponse({"detail": "해당 부서에 폴더를 연결할 권한이 없습니다."}, status=403)

    conn, _ = StorageConnection.objects.get_or_create(
        user=request.user,
        provider=provider,
        ownership=StorageConnection.Ownership.PERSONAL,
        defaults={"account_email": request.user.email or "", "status": StorageConnection.Status.CONNECTED},
    )

    is_default = bool(payload.get("is_default", True))
    if is_default:
        StorageFolder.objects.filter(owner=request.user, purpose=purpose, is_default=True).update(
            is_default=False
        )

    folder = StorageFolder.objects.create(
        connection=conn,
        owner=request.user,
        department=department,
        purpose=purpose,
        name=name,
        external_folder_id=external_folder_id,
        folder_path=(payload.get("folder_path") or f"/{name}").strip(),
        is_default=is_default,
    )
    return JsonResponse(
        {
            "id": folder.id,
            "name": folder.name,
            "purpose": folder.purpose,
            "external_folder_id": folder.external_folder_id,
            "folder_path": folder.folder_path,
            "is_default": folder.is_default,
        },
        status=201,
    )


@require_http_methods(["GET", "POST"])
@api_login_required
def api_documents(request):
    if request.method == "GET":
        qs = _accessible_documents_qs(request.user)
        scope = request.GET.get("scope", "all")
        if scope == "mine":
            qs = qs.filter(created_by=request.user)
        elif scope == "department":
            qs = qs.filter(visibility=OfficeDocument.Visibility.DEPARTMENT)
        elif scope == "official":
            qs = qs.filter(visibility=OfficeDocument.Visibility.OFFICIAL)
        elif scope == "starred":
            qs = qs.filter(is_starred=True)

        doc_type = request.GET.get("doc_type")
        if doc_type:
            types = [t.strip().upper() for t in doc_type.split(",") if t.strip()]
            qs = qs.filter(doc_type__in=types)

        query = (request.GET.get("q") or "").strip()
        if query:
            qs = qs.filter(title__icontains=query)

        return JsonResponse({"documents": [_serialize_document(d) for d in qs[:50]]})

    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    title = (payload.get("title") or "").strip()
    if not title:
        return JsonResponse({"detail": "문서 제목은 필수입니다."}, status=400)

    doc_type = (payload.get("doc_type") or OfficeDocument.DocType.MD).upper()
    if doc_type not in {c[0] for c in OfficeDocument.DocType.choices}:
        return JsonResponse({"detail": "지원하지 않는 문서 형식입니다."}, status=400)

    visibility = payload.get("visibility", OfficeDocument.Visibility.PRIVATE)
    if visibility not in {c[0] for c in OfficeDocument.Visibility.choices}:
        return JsonResponse({"detail": "지원하지 않는 공개 범위입니다."}, status=400)

    department = None
    if payload.get("department_id"):
        department = get_object_or_404(Department, pk=payload["department_id"])

    storage_folder = None
    if payload.get("storage_folder_id"):
        storage_folder = get_object_or_404(StorageFolder, pk=payload["storage_folder_id"], owner=request.user)

    content_text = payload.get("content", "")
    content_bytes = content_text.encode("utf-8") if isinstance(content_text, str) else b""

    try:
        doc = create_office_document(
            user=request.user,
            title=title,
            doc_type=doc_type,
            visibility=visibility,
            department=department,
            storage_folder=storage_folder,
            content_bytes=content_bytes,
            request=request,
        )
    except PermissionError as exc:
        return JsonResponse({"detail": str(exc)}, status=403)
    except (ValueError, StorageError) as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    return JsonResponse({"document": _serialize_document(doc)}, status=201)


@require_http_methods(["GET", "PATCH", "DELETE"])
@api_login_required
def api_document_detail(request, doc_id: int):
    doc = get_object_or_404(
        OfficeDocument.objects.select_related("created_by", "created_by__profile", "department"),
        pk=doc_id,
        is_deleted=False,
    )

    if request.method == "GET":
        if not can_view_office_document(request.user, doc):
            return JsonResponse({"detail": "문서 열람 권한이 없습니다."}, status=403)
        raw = read_office_document_bytes(user=request.user, doc=doc, request=request)
        text_preview = None
        if doc.doc_type in {OfficeDocument.DocType.MD, OfficeDocument.DocType.TXT}:
            text_preview = raw.decode("utf-8", errors="replace")
        return JsonResponse(
            {
                "document": _serialize_document(doc),
                "can_edit": can_edit_office_document(request.user, doc),
                "text_content": text_preview,
                "revisions": list(
                    doc.revisions.values("version_number", "content_sha256", "file_size", "note", "created_at")[:10]
                ),
            }
        )

    if request.method == "DELETE":
        if not can_edit_office_document(request.user, doc):
            return JsonResponse({"detail": "문서 삭제 권한이 없습니다."}, status=403)
        doc.is_deleted = True
        doc.save(update_fields=["is_deleted", "updated_at"])
        record_audit(
            actor=request.user,
            action="DOCUMENT_DELETE",
            target_type="OfficeDocument",
            target_id=str(doc.id),
            request=request,
        )
        return JsonResponse({"ok": True})

    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    content_bytes = None
    if "content" in payload and isinstance(payload["content"], str):
        content_bytes = payload["content"].encode("utf-8")

    try:
        updated = update_office_document_content(
            user=request.user,
            doc=doc,
            content_bytes=content_bytes,
            title=payload.get("title"),
            is_starred=payload.get("is_starred"),
            expected_etag=payload.get("expected_etag"),
            note=payload.get("note", ""),
            request=request,
        )
    except PermissionError as exc:
        return JsonResponse({"detail": str(exc)}, status=403)
    except StorageConflictError as exc:
        return JsonResponse({"detail": str(exc), "code": "CONFLICT"}, status=409)
    except StorageError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    return JsonResponse({"document": _serialize_document(updated)})


@require_GET
@api_login_required
def api_document_download(request, doc_id: int):
    doc = get_object_or_404(OfficeDocument, pk=doc_id, is_deleted=False)
    if not can_view_office_document(request.user, doc):
        return JsonResponse({"detail": "문서 다운로드 권한이 없습니다."}, status=403)
    raw = read_office_document_bytes(user=request.user, doc=doc, request=request)
    response = HttpResponse(raw, content_type=doc.mime_type or "application/octet-stream")
    response["Content-Disposition"] = f'attachment; filename="{doc.title}"'
    return response


@require_http_methods(["POST"])
@api_login_required
def api_document_upload(request):
    uploaded = request.FILES.get("file")
    if uploaded is None:
        return JsonResponse({"detail": "업로드할 파일(file)이 필요합니다."}, status=400)
    if uploaded.size > MAX_UPLOAD_SIZE_BYTES:
        return JsonResponse({"detail": "파일 크기는 최대 50MB까지 허용됩니다."}, status=400)

    orig_name = uploaded.name or "untitled.hwpx"
    dot_idx = orig_name.rfind(".")
    ext = orig_name[dot_idx:].lower() if dot_idx != -1 else ""
    doc_type = EXTENSION_TO_DOC_TYPE.get(ext)
    if not doc_type:
        return JsonResponse(
            {"detail": f"지원하지 않는 파일 확장자입니다: {ext or '(없음)'}"},
            status=400,
        )

    title = (request.POST.get("title") or "").strip()
    if not title:
        title = orig_name[:dot_idx] if dot_idx > 0 else orig_name

    visibility = request.POST.get("visibility") or OfficeDocument.Visibility.PRIVATE
    if visibility not in {c[0] for c in OfficeDocument.Visibility.choices}:
        return JsonResponse({"detail": "지원하지 않는 공개 범위입니다."}, status=400)

    department = None
    dept_id_raw = request.POST.get("department_id")
    if dept_id_raw:
        department = get_object_or_404(Department, pk=dept_id_raw)

    storage_folder = None
    folder_id_raw = request.POST.get("storage_folder_id")
    if folder_id_raw:
        storage_folder = get_object_or_404(StorageFolder, pk=folder_id_raw, owner=request.user)

    try:
        doc = create_office_document(
            user=request.user,
            title=title,
            doc_type=doc_type,
            visibility=visibility,
            department=department,
            storage_folder=storage_folder,
            content_bytes=uploaded.read(),
            request=request,
        )
    except PermissionError as exc:
        return JsonResponse({"detail": str(exc)}, status=403)
    except (ValueError, StorageError) as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    return JsonResponse({"document": _serialize_document(doc)}, status=201)


@require_http_methods(["GET", "PUT"])
@api_login_required
def api_document_content(request, doc_id: int):
    doc = get_object_or_404(OfficeDocument, pk=doc_id, is_deleted=False)

    if request.method == "GET":
        if not can_view_office_document(request.user, doc):
            return JsonResponse({"detail": "문서 열람 권한이 없습니다."}, status=403)
        raw = read_office_document_bytes(user=request.user, doc=doc, request=request)
        response = HttpResponse(raw, content_type=doc.mime_type or "application/octet-stream")
        response["ETag"] = doc.remote_etag
        response["X-Document-Version"] = str(doc.version)
        return response

    if not can_edit_office_document(request.user, doc):
        return JsonResponse({"detail": "문서 저장 권한이 없습니다."}, status=403)

    if request.FILES.get("file"):
        uploaded = request.FILES["file"]
        if uploaded.size > MAX_UPLOAD_SIZE_BYTES:
            return JsonResponse({"detail": "파일 크기는 최대 50MB까지 허용됩니다."}, status=400)
        content_bytes = uploaded.read()
        expected_etag = request.POST.get("expected_etag") or request.headers.get("X-Expected-ETag")
        note = request.POST.get("note") or request.headers.get("X-Save-Note", "웹 오피스 바이너리 저장")
    else:
        content_bytes = request.body or b""
        if len(content_bytes) > MAX_UPLOAD_SIZE_BYTES:
            return JsonResponse({"detail": "파일 크기는 최대 50MB까지 허용됩니다."}, status=400)
        expected_etag = request.headers.get("X-Expected-ETag")
        note = request.headers.get("X-Save-Note", "웹 오피스 바이너리 저장")

    try:
        updated = update_office_document_content(
            user=request.user,
            doc=doc,
            content_bytes=content_bytes,
            expected_etag=expected_etag,
            note=note,
            request=request,
        )
    except PermissionError as exc:
        return JsonResponse({"detail": str(exc)}, status=403)
    except StorageConflictError as exc:
        return JsonResponse({"detail": str(exc), "code": "CONFLICT"}, status=409)
    except StorageError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    return JsonResponse({"document": _serialize_document(updated)})
