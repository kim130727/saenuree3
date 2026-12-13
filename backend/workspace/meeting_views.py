from __future__ import annotations

from dataclasses import asdict
from datetime import datetime

from django.db.models import Q
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.views.decorators.http import require_GET, require_http_methods

from .api_views import _parse_json_body, _user_display_name, api_login_required
from .meeting_adapter import get_meeting_provider_adapter
from .models import (
    Department,
    DepartmentMembership,
    Meeting,
    MeetingRoom,
    Notification,
    NotificationPreference,
    OfficeDocument,
)
from .permissions import can_access_department, get_user_department_ids, is_workspace_admin
from .services import get_or_create_default_church, record_audit


@require_GET
@api_login_required
def api_meeting_capabilities(request):
    adapter = get_meeting_provider_adapter("whaleon")
    return JsonResponse({"capabilities": asdict(adapter.get_capabilities())})


@require_http_methods(["GET", "POST"])
@api_login_required
def api_meeting_rooms(request):
    church = get_or_create_default_church()
    if request.method == "GET":
        qs = MeetingRoom.objects.filter(church=church).select_related("department", "owner")
        if not is_workspace_admin(request.user):
            dept_ids = get_user_department_ids(request.user)
            qs = qs.filter(
                Q(is_private=False) | Q(owner=request.user) | Q(department_id__in=dept_ids)
            ).distinct()
        return JsonResponse(
            {
                "rooms": [
                    {
                        "id": r.id,
                        "name": r.name,
                        "provider": r.provider,
                        "join_url": r.join_url,
                        "is_private": r.is_private,
                        "department": {"id": r.department_id, "name": r.department.name}
                        if r.department_id
                        else None,
                        "owner": _user_display_name(r.owner),
                    }
                    for r in qs
                ]
            }
        )

    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    provider = payload.get("provider") or MeetingRoom.Provider.WHALEON
    name = (payload.get("name") or "").strip()
    join_url = (payload.get("join_url") or "").strip()
    if not name or not join_url:
        return JsonResponse({"detail": "회의실명과 공식 참여 링크는 필수입니다."}, status=400)

    try:
        adapter = get_meeting_provider_adapter(provider)
        valid_url = adapter.validate_link(join_url)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    department = None
    if payload.get("department_id"):
        department = get_object_or_404(Department, pk=payload["department_id"])
        if not can_access_department(request.user, department):
            return JsonResponse({"detail": "해당 부서에 회의실을 등록할 권한이 없습니다."}, status=403)

    room = MeetingRoom.objects.create(
        church=church,
        department=department,
        provider=provider,
        name=name,
        join_url=valid_url,
        is_private=bool(payload.get("is_private", True)),
        owner=request.user,
    )
    record_audit(
        actor=request.user,
        action="MEETING_ROOM_CREATE",
        target_type="MeetingRoom",
        target_id=str(room.id),
        request=request,
    )
    return JsonResponse({"room": {"id": room.id, "name": room.name, "join_url": room.join_url}}, status=201)


@require_http_methods(["GET", "POST"])
@api_login_required
def api_meetings(request):
    church = get_or_create_default_church()
    if request.method == "GET":
        qs = Meeting.objects.filter(church=church).select_related(
            "department", "host", "host__profile", "room", "material_document"
        )
        if not is_workspace_admin(request.user):
            dept_ids = get_user_department_ids(request.user)
            qs = qs.filter(
                Q(department__isnull=True) | Q(host=request.user) | Q(department_id__in=dept_ids)
            ).distinct()
        return JsonResponse(
            {
                "meetings": [
                    {
                        "id": m.id,
                        "title": m.title,
                        "meeting_type": m.meeting_type,
                        "meeting_type_label": m.get_meeting_type_display(),
                        "provider": m.provider,
                        "join_url": m.join_url,
                        "start_at": m.start_at.isoformat(),
                        "end_at": m.end_at.isoformat() if m.end_at else None,
                        "recurrence_rule": m.recurrence_rule,
                        "agenda": m.agenda,
                        "department": {"id": m.department_id, "name": m.department.name}
                        if m.department_id
                        else None,
                        "host": _user_display_name(m.host),
                        "material_document_id": m.material_document_id,
                        "minutes_submission_id": m.minutes_submission_id,
                        "approval_document_id": m.approval_document_id,
                    }
                    for m in qs[:40]
                ]
            }
        )

    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    title = (payload.get("title") or "").strip()
    start_raw = (payload.get("start_at") or "").strip()
    if not title or not start_raw:
        return JsonResponse({"detail": "회의명과 시작 시각은 필수입니다."}, status=400)
    try:
        start_at = datetime.fromisoformat(start_raw)
    except ValueError:
        return JsonResponse({"detail": "시작 시각은 ISO 형식이어야 합니다."}, status=400)

    room = None
    if payload.get("room_id"):
        room = get_object_or_404(MeetingRoom, pk=payload["room_id"], church=church)

    provider = payload.get("provider") or (room.provider if room else MeetingRoom.Provider.WHALEON)
    raw_url = (payload.get("join_url") or (room.join_url if room else "")).strip()
    try:
        adapter = get_meeting_provider_adapter(provider)
        valid_url = adapter.validate_link(raw_url)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    department = None
    if payload.get("department_id"):
        department = get_object_or_404(Department, pk=payload["department_id"])
        if not can_access_department(request.user, department):
            return JsonResponse({"detail": "해당 부서에 회의를 등록할 권한이 없습니다."}, status=403)

    material_doc = None
    if payload.get("material_document_id"):
        material_doc = get_object_or_404(OfficeDocument, pk=payload["material_document_id"], is_deleted=False)

    meeting = Meeting.objects.create(
        church=church,
        room=room,
        department=department,
        title=title,
        meeting_type=payload.get("meeting_type") or Meeting.MeetingType.COMMITTEE,
        provider=provider,
        join_url=valid_url,
        start_at=start_at,
        recurrence_rule=(payload.get("recurrence_rule") or "").strip(),
        agenda=payload.get("agenda", ""),
        material_document=material_doc,
        host=request.user,
    )

    # 부서 소속원에게 온라인 회의 알림 발송
    if department:
        member_ids = DepartmentMembership.objects.filter(
            department=department, is_active=True
        ).values_list("user_id", flat=True)
        Notification.objects.bulk_create(
            [
                Notification(
                    recipient_id=uid,
                    category=Notification.Category.MEETING,
                    title=f"온라인 회의 안내: {meeting.title}",
                    message=f"{meeting.start_at.isoformat()} · 네이버 웨일온 회의가 등록되었습니다.",
                    link_url="/meetings",
                )
                for uid in member_ids
            ]
        )

    record_audit(
        actor=request.user,
        action="MEETING_CREATE",
        target_type="Meeting",
        target_id=str(meeting.id),
        request=request,
    )
    return JsonResponse({"meeting": {"id": meeting.id, "title": meeting.title, "join_url": meeting.join_url}}, status=201)


@require_GET
@api_login_required
def api_notifications(request):
    qs = Notification.objects.filter(recipient=request.user)
    unread_count = qs.filter(is_read=False).count()
    pref, _ = NotificationPreference.objects.get_or_create(user=request.user)
    return JsonResponse(
        {
            "unread_count": unread_count,
            "preferences": {
                "in_app_enabled": pref.in_app_enabled,
                "web_push_enabled": pref.web_push_enabled,
                "email_enabled": pref.email_enabled,
            },
            "notifications": [
                {
                    "id": n.id,
                    "category": n.category,
                    "category_label": n.get_category_display(),
                    "title": n.title,
                    "message": n.message,
                    "link_url": n.link_url,
                    "is_read": n.is_read,
                    "created_at": n.created_at.isoformat(),
                }
                for n in qs[:30]
            ],
        }
    )


@require_http_methods(["POST"])
@api_login_required
def api_notifications_mark_read(request):
    Notification.objects.filter(recipient=request.user, is_read=False).update(is_read=True)
    return JsonResponse({"ok": True})


@require_http_methods(["PATCH"])
@api_login_required
def api_notification_preferences(request):
    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)
    pref, _ = NotificationPreference.objects.get_or_create(user=request.user)
    for field in ("in_app_enabled", "web_push_enabled", "email_enabled"):
        if field in payload:
            setattr(pref, field, bool(payload[field]))
    pref.save()
    return JsonResponse(
        {
            "in_app_enabled": pref.in_app_enabled,
            "web_push_enabled": pref.web_push_enabled,
            "email_enabled": pref.email_enabled,
        }
    )
