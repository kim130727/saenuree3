from __future__ import annotations

import json

from django.db import transaction
from django.db.models import Q
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.views.decorators.http import require_http_methods

from .api_views import _parse_json_body, _serialize_document, _user_display_name, api_login_required
from .approval_bridge import sync_submission_status_from_approval
from .models import (
    Department,
    DocumentSubmission,
    DocumentTemplate,
    OfficeDocument,
    TemplateVersion,
)
from .permissions import (
    can_access_department,
    get_user_department_ids,
    get_user_roles,
    is_workspace_admin,
)
from .services import create_office_document, get_or_create_default_church, record_audit
from .template_engine import (
    SchemaValidationError,
    ensure_starter_templates,
    extract_normalized_columns,
    resolve_field_bindings,
    validate_submission_data,
)


def _can_manage_templates(user) -> bool:
    if is_workspace_admin(user):
        return True
    roles = set(get_user_roles(user))
    return bool(roles & {"SYSTEM_ADMIN", "CHURCH_ADMIN", "PASTOR", "MINISTER", "CHAIR"})


def _serialize_version(ver: TemplateVersion) -> dict:
    return {
        "id": ver.id,
        "version_number": ver.version_number,
        "source_file_id": ver.source_file_id,
        "source_file_name": ver.source_file_name,
        "schema_json": ver.schema_json,
        "bindings_json": ver.bindings_json,
        "is_published": ver.is_published,
        "created_at": ver.created_at.isoformat(),
    }


def _serialize_template(tpl: DocumentTemplate) -> dict:
    latest = tpl.versions.filter(is_published=True).first() or tpl.versions.first()
    return {
        "id": tpl.id,
        "name": tpl.name,
        "slug": tpl.slug,
        "category": tpl.category,
        "category_label": tpl.get_category_display(),
        "doc_type": tpl.doc_type,
        "description": tpl.description,
        "visibility": tpl.visibility,
        "requires_approval": tpl.requires_approval,
        "department": (
            {"id": tpl.department_id, "name": tpl.department.name} if tpl.department_id else None
        ),
        "latest_version": _serialize_version(latest) if latest else None,
        "version_count": tpl.versions.count(),
        "updated_at": tpl.updated_at.isoformat(),
    }


def _serialize_submission(sub: DocumentSubmission, *, include_schema: bool = False) -> dict:
    if sub.approval_document_id:
        sync_submission_status_from_approval(sub)
    tv = sub.template_version
    tpl = tv.template
    payload = {
        "id": sub.id,
        "title": sub.title,
        "status": sub.status,
        "status_label": sub.get_status_display(),
        "template_id": tpl.id,
        "template_name": tpl.name,
        "template_slug": tpl.slug,
        "template_version_id": tv.id,
        "template_version_number": tv.version_number,
        "doc_type": tpl.doc_type,
        "requires_approval": tpl.requires_approval,
        "created_by": {
            "id": sub.created_by_id,
            "username": sub.created_by.username,
            "display_name": _user_display_name(sub.created_by),
        },
        "department": (
            {"id": sub.department_id, "name": sub.department.name} if sub.department_id else None
        ),
        "data_json": sub.data_json,
        "event_date": sub.event_date.isoformat() if sub.event_date else None,
        "amount_krw": sub.amount_krw,
        "participant_count": sub.participant_count,
        "office_document_id": sub.office_document_id,
        "approval_document_id": sub.approval_document_id,
        "field_bindings": resolve_field_bindings(tv.bindings_json, sub.data_json),
        "created_at": sub.created_at.isoformat(),
        "updated_at": sub.updated_at.isoformat(),
    }
    if include_schema:
        payload["schema_json"] = tv.schema_json
        payload["bindings_json"] = tv.bindings_json
    return payload


def _can_view_submission(user, sub: DocumentSubmission) -> bool:
    if is_workspace_admin(user) or sub.created_by_id == user.id:
        return True
    if sub.department_id and sub.department_id in get_user_department_ids(user):
        return True
    return False


@require_http_methods(["GET", "POST"])
@api_login_required
def api_templates(request):
    church = get_or_create_default_church()
    ensure_starter_templates(church)

    if request.method == "GET":
        dept_ids = get_user_department_ids(request.user)
        qs = (
            DocumentTemplate.objects.filter(church=church, is_active=True)
            .select_related("department")
            .prefetch_related("versions")
        )
        if not is_workspace_admin(request.user):
            qs = qs.filter(
                Q(visibility=OfficeDocument.Visibility.OFFICIAL)
                | Q(created_by=request.user)
                | Q(visibility=OfficeDocument.Visibility.DEPARTMENT, department_id__in=dept_ids)
            ).distinct()
        return JsonResponse(
            {
                "can_manage": _can_manage_templates(request.user),
                "templates": [_serialize_template(t) for t in qs],
            }
        )

    if not _can_manage_templates(request.user):
        return JsonResponse({"detail": "템플릿 생성 권한이 없습니다."}, status=403)

    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    name = (payload.get("name") or "").strip()
    slug = (payload.get("slug") or "").strip()
    schema_json = payload.get("schema_json")
    if not name or not slug:
        return JsonResponse({"detail": "템플릿 이름(name)과 코드(slug)는 필수입니다."}, status=400)
    if not isinstance(schema_json, dict) or not isinstance(schema_json.get("properties"), dict):
        return JsonResponse({"detail": "유효한 JSON Schema(properties)가 필요합니다."}, status=400)

    if DocumentTemplate.objects.filter(church=church, slug=slug).exists():
        return JsonResponse({"detail": "이미 존재하는 템플릿 코드입니다."}, status=409)

    department = None
    if payload.get("department_id"):
        department = get_object_or_404(Department, pk=payload["department_id"])
        if not can_access_department(request.user, department):
            return JsonResponse({"detail": "해당 부서에 템플릿을 등록할 권한이 없습니다."}, status=403)

    with transaction.atomic():
        tpl = DocumentTemplate.objects.create(
            church=church,
            department=department,
            name=name,
            slug=slug,
            category=payload.get("category") or DocumentTemplate.Category.ADMIN,
            doc_type=(payload.get("doc_type") or OfficeDocument.DocType.HWPX).upper(),
            description=payload.get("description", ""),
            visibility=payload.get("visibility") or OfficeDocument.Visibility.OFFICIAL,
            requires_approval=bool(payload.get("requires_approval", False)),
            default_approval_line_json=payload.get("default_approval_line_json") or {},
            created_by=request.user,
        )
        TemplateVersion.objects.create(
            template=tpl,
            version_number=1,
            schema_json=schema_json,
            bindings_json=payload.get("bindings_json") or {},
            is_published=True,
            created_by=request.user,
        )
        record_audit(
            actor=request.user,
            action="TEMPLATE_CREATE",
            target_type="DocumentTemplate",
            target_id=str(tpl.id),
            request=request,
            metadata={"slug": tpl.slug},
        )

    return JsonResponse({"template": _serialize_template(tpl)}, status=201)


@require_http_methods(["GET", "POST"])
@api_login_required
def api_template_versions(request, template_id: int):
    tpl = get_object_or_404(DocumentTemplate, pk=template_id, is_active=True)

    if request.method == "GET":
        return JsonResponse(
            {
                "template_id": tpl.id,
                "versions": [_serialize_version(v) for v in tpl.versions.all()],
            }
        )

    if not _can_manage_templates(request.user):
        return JsonResponse({"detail": "템플릿 버전 배포 권한이 없습니다."}, status=403)

    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    schema_json = payload.get("schema_json")
    if not isinstance(schema_json, dict) or not isinstance(schema_json.get("properties"), dict):
        return JsonResponse({"detail": "유효한 JSON Schema(properties)가 필요합니다."}, status=400)

    latest = tpl.versions.order_by("-version_number").first()
    next_num = (latest.version_number + 1) if latest else 1

    ver = TemplateVersion.objects.create(
        template=tpl,
        version_number=next_num,
        source_file_id=payload.get("source_file_id", latest.source_file_id if latest else ""),
        source_file_name=payload.get("source_file_name", latest.source_file_name if latest else ""),
        schema_json=schema_json,
        bindings_json=payload.get("bindings_json") or {},
        is_published=True,
        created_by=request.user,
    )
    record_audit(
        actor=request.user,
        action="TEMPLATE_VERSION_PUBLISH",
        target_type="TemplateVersion",
        target_id=str(ver.id),
        request=request,
        metadata={"template_id": tpl.id, "version_number": ver.version_number},
    )
    return JsonResponse({"version": _serialize_version(ver)}, status=201)


@require_http_methods(["GET", "POST"])
@api_login_required
def api_submissions(request):
    if request.method == "GET":
        qs = DocumentSubmission.objects.select_related(
            "template_version",
            "template_version__template",
            "created_by",
            "created_by__profile",
            "department",
        )
        if not is_workspace_admin(request.user):
            dept_ids = get_user_department_ids(request.user)
            qs = qs.filter(Q(created_by=request.user) | Q(department_id__in=dept_ids)).distinct()

        template_id = request.GET.get("template_id")
        if template_id:
            qs = qs.filter(template_version__template_id=template_id)

        status_filter = request.GET.get("status")
        if status_filter:
            qs = qs.filter(status=status_filter.upper())

        query = (request.GET.get("q") or "").strip()
        if query:
            qs = qs.filter(title__icontains=query)

        return JsonResponse({"submissions": [_serialize_submission(s) for s in qs[:50]]})

    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    version_id = payload.get("template_version_id")
    if not version_id:
        return JsonResponse({"detail": "template_version_id는 필수입니다."}, status=400)

    tv = get_object_or_404(TemplateVersion.objects.select_related("template"), pk=version_id)
    tpl = tv.template

    raw_data = payload.get("data_json") or {}
    try:
        cleaned_data = validate_submission_data(tv.schema_json, raw_data)
    except SchemaValidationError as exc:
        return JsonResponse({"detail": str(exc), "errors": exc.errors}, status=400)

    department = None
    if payload.get("department_id"):
        department = get_object_or_404(Department, pk=payload["department_id"])
        if not can_access_department(request.user, department):
            return JsonResponse({"detail": "해당 부서에 제출할 권한이 없습니다."}, status=403)

    title = (payload.get("title") or "").strip()
    if not title:
        title = (
            cleaned_data.get("event_name")
            or cleaned_data.get("sermon_title")
            or f"{tpl.name} ({request.user.username})"
        )

    normalized = extract_normalized_columns(tv.schema_json, cleaned_data)
    bindings = resolve_field_bindings(tv.bindings_json, cleaned_data)

    create_doc = bool(payload.get("create_office_document", True))
    office_doc = None

    with transaction.atomic():
        if create_doc:
            # MD/TXT이면 구조화 요약 초안 텍스트 생성, HWP/HWPX면 빈 문서 생성 + 바인딩 메타 기록
            if tpl.doc_type in {OfficeDocument.DocType.MD, OfficeDocument.DocType.TXT}:
                lines = [f"# {title}", ""]
                for k, v in bindings.items():
                    lines.append(f"- **{k}**: {v}")
                initial_bytes = "\n".join(lines).encode("utf-8")
            else:
                initial_bytes = b""

            office_doc = create_office_document(
                user=request.user,
                title=title,
                doc_type=tpl.doc_type,
                visibility=(
                    OfficeDocument.Visibility.DEPARTMENT
                    if department
                    else OfficeDocument.Visibility.PRIVATE
                ),
                department=department,
                content_bytes=initial_bytes,
                request=request,
            )
            office_doc.metadata_json = {
                "template_id": tpl.id,
                "template_version_id": tv.id,
                "field_bindings": bindings,
            }
            office_doc.save(update_fields=["metadata_json"])

        sub = DocumentSubmission.objects.create(
            template_version=tv,
            created_by=request.user,
            department=department,
            title=title,
            status=DocumentSubmission.Status.DRAFT,
            data_json=cleaned_data,
            event_date=normalized["event_date"],
            amount_krw=normalized["amount_krw"],
            participant_count=normalized["participant_count"],
            office_document=office_doc,
        )
        record_audit(
            actor=request.user,
            action="SUBMISSION_CREATE",
            target_type="DocumentSubmission",
            target_id=str(sub.id),
            request=request,
            metadata={"template_slug": tpl.slug, "version": tv.version_number},
        )

    return JsonResponse(
        {
            "submission": _serialize_submission(sub, include_schema=True),
            "office_document": _serialize_document(office_doc) if office_doc else None,
        },
        status=201,
    )


@require_http_methods(["GET", "PATCH"])
@api_login_required
def api_submission_detail(request, submission_id: int):
    sub = get_object_or_404(
        DocumentSubmission.objects.select_related(
            "template_version",
            "template_version__template",
            "created_by",
            "created_by__profile",
            "department",
            "office_document",
        ),
        pk=submission_id,
    )
    if not _can_view_submission(request.user, sub):
        return JsonResponse({"detail": "제출 데이터 열람 권한이 없습니다."}, status=403)

    if request.method == "GET":
        return JsonResponse({"submission": _serialize_submission(sub, include_schema=True)})

    if sub.created_by_id != request.user.id and not is_workspace_admin(request.user):
        return JsonResponse({"detail": "제출 데이터 수정 권한이 없습니다."}, status=403)

    if sub.status == DocumentSubmission.Status.APPROVED:
        return JsonResponse(
            {"detail": "최종 승인된 데이터는 덮어쓸 수 없습니다. 신규 버전으로 작성하세요."},
            status=400,
        )

    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    if "data_json" in payload:
        try:
            cleaned = validate_submission_data(sub.template_version.schema_json, payload["data_json"])
        except SchemaValidationError as exc:
            return JsonResponse({"detail": str(exc), "errors": exc.errors}, status=400)
        normalized = extract_normalized_columns(sub.template_version.schema_json, cleaned)
        sub.data_json = cleaned
        sub.event_date = normalized["event_date"]
        sub.amount_krw = normalized["amount_krw"]
        sub.participant_count = normalized["participant_count"]

        if sub.office_document_id:
            meta = dict(sub.office_document.metadata_json or {})
            meta["field_bindings"] = resolve_field_bindings(sub.template_version.bindings_json, cleaned)
            sub.office_document.metadata_json = meta
            sub.office_document.save(update_fields=["metadata_json"])

    if payload.get("title"):
        sub.title = str(payload["title"]).strip()

    sub.save()
    record_audit(
        actor=request.user,
        action="SUBMISSION_UPDATE",
        target_type="DocumentSubmission",
        target_id=str(sub.id),
        request=request,
    )
    return JsonResponse({"submission": _serialize_submission(sub, include_schema=True)})
