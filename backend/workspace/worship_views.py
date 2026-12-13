from __future__ import annotations

from datetime import date

from django.db.models import Q
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.views.decorators.http import require_http_methods

from .api_views import _parse_json_body, _user_display_name, api_login_required
from .models import OfficeDocument, Sermon, WorshipService
from .services import get_or_create_default_church, record_audit


def _serialize_sermon(s: Sermon) -> dict:
    return {
        "id": s.id,
        "sermon_date": s.sermon_date.isoformat(),
        "service_type": s.service_type,
        "title": s.title,
        "preacher": s.preacher,
        "scripture": s.scripture,
        "series": s.series,
        "tags": s.tags_json,
        "key_message": s.key_message,
        "summary": s.summary,
        "small_group_questions": s.small_group_questions,
        "manuscript_document_id": s.manuscript_document_id,
        "created_by": _user_display_name(s.created_by),
        "updated_at": s.updated_at.isoformat(),
    }


def _serialize_worship(w: WorshipService) -> dict:
    return {
        "id": w.id,
        "service_date": w.service_date.isoformat(),
        "service_name": w.service_name,
        "theme": w.theme,
        "sermon": _serialize_sermon(w.sermon) if w.sermon_id else None,
        "order_items": w.order_items_json,
        "hymns": w.hymns_json,
        "bulletin_notes": w.bulletin_notes,
        "created_by": _user_display_name(w.created_by),
        "updated_at": w.updated_at.isoformat(),
    }


@require_http_methods(["GET", "POST"])
@api_login_required
def api_sermons(request):
    church = get_or_create_default_church()
    if request.method == "GET":
        qs = Sermon.objects.filter(church=church).select_related("created_by", "created_by__profile")
        q = (request.GET.get("q") or "").strip()
        if q:
            qs = qs.filter(
                Q(title__icontains=q)
                | Q(scripture__icontains=q)
                | Q(preacher__icontains=q)
                | Q(series__icontains=q)
            )
        return JsonResponse({"sermons": [_serialize_sermon(s) for s in qs[:50]]})

    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    title = (payload.get("title") or "").strip()
    preacher = (payload.get("preacher") or "").strip()
    scripture = (payload.get("scripture") or "").strip()
    sermon_date_raw = (payload.get("sermon_date") or "").strip()
    if not title or not preacher or not scripture or not sermon_date_raw:
        return JsonResponse(
            {"detail": "설교 일자, 제목, 설교자, 성경 본문은 필수입니다."},
            status=400,
        )
    try:
        sermon_date = date.fromisoformat(sermon_date_raw)
    except ValueError:
        return JsonResponse({"detail": "설교 일자는 YYYY-MM-DD 형식이어야 합니다."}, status=400)

    manuscript_doc = None
    if payload.get("manuscript_document_id"):
        manuscript_doc = get_object_or_404(OfficeDocument, pk=payload["manuscript_document_id"])

    sermon = Sermon.objects.create(
        church=church,
        sermon_date=sermon_date,
        service_type=(payload.get("service_type") or "주일예배").strip(),
        title=title,
        preacher=preacher,
        scripture=scripture,
        series=(payload.get("series") or "").strip(),
        tags_json=payload.get("tags") if isinstance(payload.get("tags"), list) else [],
        key_message=payload.get("key_message", ""),
        summary=payload.get("summary", ""),
        small_group_questions=payload.get("small_group_questions", ""),
        manuscript_document=manuscript_doc,
        created_by=request.user,
    )
    record_audit(
        actor=request.user,
        action="SERMON_CREATE",
        target_type="Sermon",
        target_id=str(sermon.id),
        request=request,
    )
    return JsonResponse({"sermon": _serialize_sermon(sermon)}, status=201)


@require_http_methods(["GET", "POST"])
@api_login_required
def api_worship_services(request):
    church = get_or_create_default_church()
    if request.method == "GET":
        qs = WorshipService.objects.filter(church=church).select_related(
            "sermon", "sermon__created_by", "created_by", "created_by__profile"
        )
        return JsonResponse({"services": [_serialize_worship(w) for w in qs[:30]]})

    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    service_date_raw = (payload.get("service_date") or "").strip()
    if not service_date_raw:
        return JsonResponse({"detail": "예배 일자(service_date)는 필수입니다."}, status=400)
    try:
        service_date = date.fromisoformat(service_date_raw)
    except ValueError:
        return JsonResponse({"detail": "예배 일자는 YYYY-MM-DD 형식이어야 합니다."}, status=400)

    sermon = None
    if payload.get("sermon_id"):
        sermon = get_object_or_404(Sermon, pk=payload["sermon_id"], church=church)

    default_order = [
        {"order": 1, "category": "예배부름", "title": "개회 찬송 및 묵도", "assignee": "인도자"},
        {"order": 2, "category": "찬양", "title": "경배와 찬양", "assignee": "찬양팀"},
        {"order": 3, "category": "기도", "title": "대표 기도", "assignee": "장로/안수집사"},
        {"order": 4, "category": "말씀", "title": sermon.title if sermon else "설교", "assignee": sermon.preacher if sermon else "담임목사"},
        {"order": 5, "category": "봉헌/축도", "title": "봉헌 기도 및 축도", "assignee": "담임목사"},
    ]

    service = WorshipService.objects.create(
        church=church,
        service_date=service_date,
        service_name=(payload.get("service_name") or "주일예배").strip(),
        theme=(payload.get("theme") or "").strip(),
        sermon=sermon,
        order_items_json=payload.get("order_items") or default_order,
        hymns_json=payload.get("hymns") if isinstance(payload.get("hymns"), list) else [],
        bulletin_notes=payload.get("bulletin_notes", ""),
        created_by=request.user,
    )
    record_audit(
        actor=request.user,
        action="WORSHIP_SERVICE_CREATE",
        target_type="WorshipService",
        target_id=str(service.id),
        request=request,
    )
    return JsonResponse({"service": _serialize_worship(service)}, status=201)
