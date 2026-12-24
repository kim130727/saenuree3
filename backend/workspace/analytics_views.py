from __future__ import annotations

import csv
from collections import defaultdict
from io import StringIO

from django.db.models import Count, Q, Sum
from django.http import HttpResponse, JsonResponse
from django.views.decorators.http import require_GET

from .api_views import api_login_required
from .approval_bridge import sync_submission_status_from_approval
from .models import DocumentSubmission
from .permissions import get_user_department_ids, is_workspace_admin


def _analytics_queryset(request):
    """
    Phase 7 Hanabok Data 정책:
    - 기본값은 공식 통계 정책에 따라 승인된 데이터(APPROVED)만 집계 (only_approved=true)
    - 사용자가 명시적으로 only_approved=false 요청 시 본인/부서 임시저장 포함 조회 가능
    """
    qs = DocumentSubmission.objects.select_related(
        "template_version",
        "template_version__template",
        "department",
        "created_by",
        "approval_document",
    )
    if not is_workspace_admin(request.user):
        dept_ids = get_user_department_ids(request.user)
        qs = qs.filter(Q(created_by=request.user) | Q(department_id__in=dept_ids)).distinct()

    # 최신 결재 상태 동기화 보장
    for sub in qs.filter(approval_document__isnull=False):
        sync_submission_status_from_approval(sub)

    only_approved = (request.GET.get("only_approved", "true").lower() != "false")
    if only_approved:
        qs = qs.filter(status=DocumentSubmission.Status.APPROVED)

    year_raw = request.GET.get("year")
    if year_raw and year_raw.isdigit():
        qs = qs.filter(event_date__year=int(year_raw))

    dept_raw = request.GET.get("department_id")
    if dept_raw and dept_raw.isdigit():
        qs = qs.filter(department_id=int(dept_raw))

    template_slug = (request.GET.get("template_slug") or "").strip()
    if template_slug:
        qs = qs.filter(template_version__template__slug=template_slug)

    return qs, only_approved


@require_GET
@api_login_required
def api_church_data_analytics(request):
    qs, only_approved = _analytics_queryset(request)

    totals = qs.aggregate(
        submission_count=Count("id"),
        total_participants=Sum("participant_count"),
        total_amount_krw=Sum("amount_krw"),
    )

    by_dept_map: dict[str, dict] = {}
    by_month_map: dict[str, dict] = defaultdict(
        lambda: {"month": "", "count": 0, "participants": 0, "amount_krw": 0}
    )
    items = []

    for sub in qs.order_by("event_date", "id"):
        dept_name = sub.department.name if sub.department_id else "개인/미지정"
        if dept_name not in by_dept_map:
            by_dept_map[dept_name] = {
                "department": dept_name,
                "count": 0,
                "participants": 0,
                "amount_krw": 0,
            }
        by_dept_map[dept_name]["count"] += 1
        by_dept_map[dept_name]["participants"] += sub.participant_count or 0
        by_dept_map[dept_name]["amount_krw"] += sub.amount_krw or 0

        if sub.event_date:
            ym = f"{sub.event_date.year}-{sub.event_date.month:02d}"
            by_month_map[ym]["month"] = ym
            by_month_map[ym]["count"] += 1
            by_month_map[ym]["participants"] += sub.participant_count or 0
            by_month_map[ym]["amount_krw"] += sub.amount_krw or 0

        items.append(
            {
                "id": sub.id,
                "title": sub.title,
                "template_name": sub.template_version.template.name,
                "department": dept_name,
                "status": sub.status,
                "status_label": sub.get_status_display(),
                "event_date": sub.event_date.isoformat() if sub.event_date else None,
                "participant_count": sub.participant_count or 0,
                "amount_krw": sub.amount_krw or 0,
            }
        )

    return JsonResponse(
        {
            "only_approved": only_approved,
            "summary": {
                "submission_count": totals["submission_count"] or 0,
                "total_participants": totals["total_participants"] or 0,
                "total_amount_krw": totals["total_amount_krw"] or 0,
            },
            "by_department": sorted(by_dept_map.values(), key=lambda x: -x["count"]),
            "by_month": [by_month_map[k] for k in sorted(by_month_map.keys())],
            "items": items[:200],
        }
    )


@require_GET
@api_login_required
def api_church_data_export_csv(request):
    qs, _ = _analytics_queryset(request)
    buf = StringIO()
    writer = csv.writer(buf)
    writer.writerow(["ID", "제목", "템플릿", "부서", "상태", "기준일자", "참여인원", "지출액(원)"])
    for sub in qs.order_by("event_date", "id"):
        writer.writerow(
            [
                sub.id,
                sub.title,
                sub.template_version.template.name,
                sub.department.name if sub.department_id else "개인/미지정",
                sub.get_status_display(),
                sub.event_date.isoformat() if sub.event_date else "",
                sub.participant_count or 0,
                sub.amount_krw or 0,
            ]
        )

    response = HttpResponse(
        "\ufeff" + buf.getvalue(),
        content_type="text/csv; charset=utf-8",
    )
    response["Content-Disposition"] = 'attachment; filename="hanabok_ministry_report.csv"'
    return response
