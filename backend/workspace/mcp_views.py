from __future__ import annotations

import os
from typing import Any

from django.db.models import Count, Q, Sum
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.views.decorators.http import require_GET, require_http_methods

from approvals.models import Document as ApprovalDocument
from approvals.permissions import can_view_document

from .api_views import _parse_json_body, api_login_required
from .models import DocumentSubmission, DocumentTemplate, Sermon, TemplateVersion
from .permissions import get_user_department_ids, is_workspace_admin
from .pii_masker import sanitize_payload_for_ai
from .services import get_or_create_default_church, record_audit
from .template_engine import (
    SchemaValidationError,
    ensure_starter_templates,
    extract_normalized_columns,
    resolve_field_bindings,
    validate_submission_data,
)

# 고권한 작업은 AI/MCP 자율 실행 금지 (명시적 사용자 확인 + 일반 UI 경로만 허용)
DISALLOWED_AUTONOMOUS_TOOLS = {
    "approval_approve",
    "approval_reject",
    "document_share_public",
    "user_grant_admin",
}

MCP_TOOL_DEFINITIONS = [
    {
        "name": "template_list",
        "description": "사용자가 접근 가능한 공식 교회 문서 템플릿 목록을 조회합니다.",
        "input_schema": {"type": "object", "properties": {}},
        "requires_confirmation": False,
    },
    {
        "name": "template_get_schema",
        "description": "특정 템플릿 코드(slug)의 최신 JSON Schema와 누름틀 바인딩을 조회합니다.",
        "input_schema": {
            "type": "object",
            "required": ["slug"],
            "properties": {"slug": {"type": "string"}},
        },
        "requires_confirmation": False,
    },
    {
        "name": "sermon_search",
        "description": "설교 아카이브에서 제목·성경 본문·설교자·시리즈로 검색합니다.",
        "input_schema": {
            "type": "object",
            "properties": {"query": {"type": "string"}},
        },
        "requires_confirmation": False,
    },
    {
        "name": "ministry_data_query",
        "description": "승인 완료(APPROVED)된 사역 데이터의 연도별 요약 통계를 조회합니다.",
        "input_schema": {
            "type": "object",
            "properties": {"year": {"type": "integer"}},
        },
        "requires_confirmation": False,
    },
    {
        "name": "approval_status_get",
        "description": "사용자가 열람 권한을 가진 전자결재 문서의 현재 상태를 조회합니다.",
        "input_schema": {
            "type": "object",
            "required": ["approval_id"],
            "properties": {"approval_id": {"type": "integer"}},
        },
        "requires_confirmation": False,
    },
    {
        "name": "document_create_from_template",
        "description": "템플릿 스키마를 검증해 임시저장(DRAFT) 제출 데이터를 생성합니다. 결재 상신/승인은 수행하지 않습니다.",
        "input_schema": {
            "type": "object",
            "required": ["slug", "data_json"],
            "properties": {
                "slug": {"type": "string"},
                "title": {"type": "string"},
                "data_json": {"type": "object"},
            },
        },
        "requires_confirmation": True,
    },
]


def _execute_mcp_tool(request, tool_name: str, args: dict[str, Any]) -> dict[str, Any]:
    user = request.user
    church = get_or_create_default_church()

    if tool_name in DISALLOWED_AUTONOMOUS_TOOLS:
        raise PermissionError(
            "결재 승인·공유·권한 변경 등 고권한 작업은 AI/MCP에서 자율 실행할 수 없습니다."
        )

    if tool_name == "template_list":
        ensure_starter_templates(church)
        tpls = DocumentTemplate.objects.filter(church=church, is_active=True)
        return {
            "templates": [
                {
                    "id": t.id,
                    "slug": t.slug,
                    "name": t.name,
                    "category": t.category,
                    "doc_type": t.doc_type,
                    "requires_approval": t.requires_approval,
                }
                for t in tpls
            ]
        }

    if tool_name == "template_get_schema":
        ensure_starter_templates(church)
        slug = (args.get("slug") or "").strip()
        tpl = get_object_or_404(DocumentTemplate, church=church, slug=slug, is_active=True)
        latest = tpl.versions.filter(is_published=True).first()
        return {
            "slug": tpl.slug,
            "name": tpl.name,
            "version_number": latest.version_number if latest else 0,
            "schema_json": latest.schema_json if latest else {},
            "bindings_json": latest.bindings_json if latest else {},
        }

    if tool_name == "sermon_search":
        q = (args.get("query") or "").strip()
        qs = Sermon.objects.filter(church=church)
        if q:
            qs = qs.filter(
                Q(title__icontains=q) | Q(scripture__icontains=q) | Q(preacher__icontains=q)
            )
        return {
            "sermons": [
                {
                    "id": s.id,
                    "sermon_date": s.sermon_date.isoformat(),
                    "title": s.title,
                    "preacher": s.preacher,
                    "scripture": s.scripture,
                    "key_message": s.key_message,
                }
                for s in qs[:20]
            ]
        }

    if tool_name == "ministry_data_query":
        # MCP 질의는 공식 승인 완료(APPROVED) 데이터만 반환
        qs = DocumentSubmission.objects.filter(status=DocumentSubmission.Status.APPROVED)
        if not is_workspace_admin(user):
            dept_ids = get_user_department_ids(user)
            qs = qs.filter(Q(created_by=user) | Q(department_id__in=dept_ids)).distinct()
        year = args.get("year")
        if year:
            qs = qs.filter(event_date__year=int(year))
        agg = qs.aggregate(
            count=Count("id"),
            total_participants=Sum("participant_count"),
            total_amount_krw=Sum("amount_krw"),
        )
        return {
            "policy": "APPROVED_ONLY",
            "summary": {
                "count": agg["count"] or 0,
                "total_participants": agg["total_participants"] or 0,
                "total_amount_krw": agg["total_amount_krw"] or 0,
            },
        }

    if tool_name == "approval_status_get":
        approval_id = args.get("approval_id")
        doc = get_object_or_404(ApprovalDocument, pk=approval_id)
        if not can_view_document(user, doc):
            raise PermissionError("해당 전자결재 문서에 대한 열람 권한이 없습니다.")
        return {
            "id": doc.id,
            "title": doc.title,
            "status": doc.status,
            "status_label": doc.get_status_display(),
        }

    if tool_name == "document_create_from_template":
        ensure_starter_templates(church)
        slug = (args.get("slug") or "").strip()
        tpl = get_object_or_404(DocumentTemplate, church=church, slug=slug, is_active=True)
        tv: TemplateVersion | None = tpl.versions.filter(is_published=True).first()
        if not tv:
            raise ValueError("배포된 템플릿 버전이 없습니다.")
        cleaned = validate_submission_data(tv.schema_json, args.get("data_json") or {})
        normalized = extract_normalized_columns(tv.schema_json, cleaned)
        title = (args.get("title") or cleaned.get("event_name") or cleaned.get("sermon_title") or tpl.name).strip()
        sub = DocumentSubmission.objects.create(
            template_version=tv,
            created_by=user,
            title=title,
            status=DocumentSubmission.Status.DRAFT,
            data_json=cleaned,
            event_date=normalized["event_date"],
            amount_krw=normalized["amount_krw"],
            participant_count=normalized["participant_count"],
        )
        return {
            "submission_id": sub.id,
            "status": sub.status,
            "title": sub.title,
            "field_bindings": resolve_field_bindings(tv.bindings_json, cleaned),
        }

    raise ValueError(f"알 수 없는 MCP 도구입니다: {tool_name}")


@require_GET
@api_login_required
def api_mcp_tools(request):
    return JsonResponse(
        {
            "ai_enabled": os.getenv("CHURCH_AI_ENABLED", "false").lower() == "true",
            "pii_masking_enabled": True,
            "tools": MCP_TOOL_DEFINITIONS,
        }
    )


@require_http_methods(["POST"])
@api_login_required
def api_mcp_call(request):
    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    tool_name = (payload.get("tool") or "").strip()
    args = payload.get("arguments") or {}
    if not tool_name:
        return JsonResponse({"detail": "호출할 도구 이름(tool)이 필요합니다."}, status=400)

    try:
        raw_result = _execute_mcp_tool(request, tool_name, args)
    except PermissionError as exc:
        return JsonResponse({"detail": str(exc)}, status=403)
    except SchemaValidationError as exc:
        return JsonResponse({"detail": str(exc), "errors": exc.errors}, status=400)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    safe_result = sanitize_payload_for_ai(raw_result)
    record_audit(
        actor=request.user,
        action="MCP_TOOL_CALL",
        target_type="MCPTool",
        target_id=tool_name,
        request=request,
    )
    return JsonResponse({"tool": tool_name, "result": safe_result})
