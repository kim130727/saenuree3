from __future__ import annotations

import json
from datetime import date

from django.db.models import Count, Q
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.http import require_http_methods, require_POST

from workspace.api_views import api_login_required
from workspace.models import Department
from workspace.services import get_or_create_default_church, record_audit

from .models import (
    AttendanceRecord,
    AttendanceSession,
    ChurchGroup,
    GroupMembership,
    Household,
    HouseholdMembership,
    Member,
    MemberDepartment,
    MemberImportBatch,
    MembershipHistory,
    NewcomerTrack,
    PastoralCare,
)
from .permissions import (
    can_import_members,
    can_manage_members,
    can_manage_pastoral_care,
    can_view_member,
    can_view_pastoral_care,
)
from .services import apply_member_import_batch, create_member, stage_member_import, update_member


def _json_body(request) -> dict:
    if not request.body:
        return {}
    try:
        return json.loads(request.body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return {}


def _serialize_member(member: Member, *, include_detail: bool = False) -> dict:
    base = {
        "id": member.id,
        "member_no": member.member_no,
        "user_id": member.user_id,
        "name": member.name,
        "phone": "" if member.is_minor else member.phone,
        "email": "" if member.is_minor else member.email,
        "position": member.position,
        "status": member.status,
        "status_label": member.get_status_display(),
        "gender": member.gender,
        "is_minor": member.is_minor,
        "registered_at": member.registered_at.isoformat() if member.registered_at else None,
        "updated_at": member.updated_at.isoformat(),
    }
    if not include_detail:
        return base

    base.update(
        {
            "birth_date": member.birth_date.isoformat() if member.birth_date else None,
            "address": member.address,
            "note": member.note,
            "households": [
                {
                    "id": hm.id,
                    "household_id": hm.household_id,
                    "household_no": hm.household.household_no,
                    "display_name": hm.household.display_name,
                    "relation": hm.relation,
                    "relation_label": hm.get_relation_display(),
                    "is_active": hm.is_active,
                }
                for hm in member.household_memberships.select_related("household").filter(is_active=True)
            ],
            "groups": [
                {
                    "id": gm.id,
                    "group_id": gm.group_id,
                    "group_name": gm.group.name,
                    "group_type": gm.group.group_type,
                    "role": gm.role,
                    "role_label": gm.get_role_display(),
                }
                for gm in member.group_memberships.select_related("group").filter(is_active=True)
            ],
            "departments": [
                {
                    "id": md.id,
                    "department_id": md.department_id,
                    "department_name": md.department.name,
                    "role": md.role,
                    "valid_from": md.valid_from.isoformat() if md.valid_from else None,
                    "valid_to": md.valid_to.isoformat() if md.valid_to else None,
                }
                for md in member.member_departments.select_related("department").filter(is_active=True)
            ],
            "histories": [
                {
                    "id": h.id,
                    "event_type": h.event_type,
                    "event_type_label": h.get_event_type_display(),
                    "event_date": h.event_date.isoformat(),
                    "note": h.note,
                }
                for h in member.histories.all()[:30]
            ],
        }
    )
    return base


@require_http_methods(["GET", "POST"])
@api_login_required
def api_members(request):
    church = get_or_create_default_church()

    if request.method == "POST":
        if not can_manage_members(request.user):
            return JsonResponse({"detail": "교적 등록 권한이 없습니다."}, status=403)
        data = _json_body(request)
        try:
            member = create_member(actor=request.user, data=data, church=church, request=request)
        except ValueError as exc:
            return JsonResponse({"detail": str(exc)}, status=400)
        return JsonResponse({"member": _serialize_member(member, include_detail=True)}, status=201)

    # GET: 교적담당/목회자/관리자는 전체 조회, 일반 성도는 본인 연결 교적만 조회
    if can_manage_members(request.user):
        qs = Member.objects.filter(church=church)
    else:
        qs = Member.objects.filter(church=church, user=request.user)

    search = (request.GET.get("q") or "").strip()
    status_filter = (request.GET.get("status") or "").strip()
    position_filter = (request.GET.get("position") or "").strip()
    department_id = (request.GET.get("department_id") or "").strip()

    if search:
        qs = qs.filter(Q(name__icontains=search) | Q(member_no__icontains=search) | Q(position__icontains=search))
    if status_filter:
        qs = qs.filter(status=status_filter)
    if position_filter:
        qs = qs.filter(position__icontains=position_filter)
    if department_id.isdigit():
        qs = qs.filter(member_departments__department_id=int(department_id), member_departments__is_active=True).distinct()

    try:
        page = max(1, int(request.GET.get("page") or "1"))
        page_size = min(100, max(1, int(request.GET.get("page_size") or "25")))
    except ValueError:
        page, page_size = 1, 25

    total = qs.count()
    start = (page - 1) * page_size
    items = [_serialize_member(m) for m in qs[start : start + page_size]]

    summary = {}
    if can_manage_members(request.user):
        status_counts = dict(
            Member.objects.filter(church=church).values_list("status").annotate(c=Count("id"))
        )
        summary = {
            "total_members": sum(status_counts.values()),
            "active_members": status_counts.get(Member.Status.ACTIVE, 0),
            "newcomers": status_counts.get(Member.Status.NEWCOMER, 0),
            "households": Household.objects.filter(church=church).count(),
            "groups": ChurchGroup.objects.filter(church=church, is_active=True).count(),
        }

    return JsonResponse(
        {
            "can_manage": can_manage_members(request.user),
            "can_import": can_import_members(request.user),
            "summary": summary,
            "pagination": {"page": page, "page_size": page_size, "total": total},
            "members": items,
        }
    )


@require_http_methods(["GET", "PATCH"])
@api_login_required
def api_member_detail(request, member_id: int):
    church = get_or_create_default_church()
    member = get_object_or_404(Member, pk=member_id, church=church)

    if not can_view_member(request.user, member):
        return JsonResponse({"detail": "교적 열람 권한이 없습니다."}, status=403)

    if request.method == "PATCH":
        if not can_manage_members(request.user):
            return JsonResponse({"detail": "교적 수정 권한이 없습니다."}, status=403)
        data = _json_body(request)
        try:
            member = update_member(actor=request.user, member=member, data=data, request=request)
        except ValueError as exc:
            return JsonResponse({"detail": str(exc)}, status=400)

    return JsonResponse({"member": _serialize_member(member, include_detail=True)})


@require_POST
@api_login_required
def api_member_history(request, member_id: int):
    if not can_manage_members(request.user):
        return JsonResponse({"detail": "교적 이력 등록 권한이 없습니다."}, status=403)
    church = get_or_create_default_church()
    member = get_object_or_404(Member, pk=member_id, church=church)
    data = _json_body(request)
    event_type = (data.get("event_type") or "").strip()
    if event_type not in {c[0] for c in MembershipHistory.EventType.choices}:
        return JsonResponse({"detail": "유효하지 않은 이력 유형입니다."}, status=400)
    raw_date = (data.get("event_date") or "").strip()
    try:
        ev_date = date.fromisoformat(raw_date) if raw_date else timezone.localdate()
    except ValueError:
        return JsonResponse({"detail": "일자 형식이 올바르지 않습니다 (YYYY-MM-DD)."}, status=400)

    hist = MembershipHistory.objects.create(
        member=member,
        event_type=event_type,
        event_date=ev_date,
        note=(data.get("note") or "").strip()[:300],
        recorded_by=request.user,
    )
    return JsonResponse(
        {
            "history": {
                "id": hist.id,
                "event_type": hist.event_type,
                "event_type_label": hist.get_event_type_display(),
                "event_date": hist.event_date.isoformat(),
                "note": hist.note,
            }
        },
        status=201,
    )


@require_http_methods(["GET", "POST"])
@api_login_required
def api_households(request):
    if not can_manage_members(request.user):
        return JsonResponse({"detail": "가정/세대 관리 권한이 없습니다."}, status=403)
    church = get_or_create_default_church()

    if request.method == "POST":
        data = _json_body(request)
        display_name = (data.get("display_name") or "").strip()
        if not display_name:
            return JsonResponse({"detail": "가정명은 필수입니다."}, status=400)
        hh_no = (data.get("household_no") or "").strip() or f"H-{Household.objects.filter(church=church).count() + 1:04d}"
        hh, _ = Household.objects.get_or_create(
            church=church,
            household_no=hh_no,
            defaults={"display_name": display_name, "address": (data.get("address") or "").strip()},
        )
        member_id = data.get("member_id")
        if member_id:
            member = get_object_or_404(Member, pk=member_id, church=church)
            relation = (data.get("relation") or HouseholdMembership.Relation.HEAD).strip()
            if relation not in {c[0] for c in HouseholdMembership.Relation.choices}:
                relation = HouseholdMembership.Relation.OTHER
            HouseholdMembership.objects.get_or_create(
                member=member,
                household=hh,
                is_active=True,
                defaults={"relation": relation, "valid_from": timezone.localdate()},
            )
        return JsonResponse(
            {"household": {"id": hh.id, "household_no": hh.household_no, "display_name": hh.display_name}},
            status=201,
        )

    households = [
        {
            "id": hh.id,
            "household_no": hh.household_no,
            "display_name": hh.display_name,
            "member_count": hh.memberships.filter(is_active=True).count(),
        }
        for hh in Household.objects.filter(church=church)[:100]
    ]
    return JsonResponse({"households": households})


@require_http_methods(["GET", "POST"])
@api_login_required
def api_church_groups(request):
    if not can_manage_members(request.user):
        return JsonResponse({"detail": "목장/조직 관리 권한이 없습니다."}, status=403)
    church = get_or_create_default_church()

    if request.method == "POST":
        data = _json_body(request)
        name = (data.get("name") or "").strip()
        if not name:
            return JsonResponse({"detail": "그룹명은 필수입니다."}, status=400)
        gtype = (data.get("group_type") or ChurchGroup.GroupType.CELL).strip()
        if gtype not in {c[0] for c in ChurchGroup.GroupType.choices}:
            gtype = ChurchGroup.GroupType.CELL
        dept = None
        if data.get("department_id"):
            dept = get_object_or_404(Department, pk=data["department_id"], church=church)
        group, _ = ChurchGroup.objects.get_or_create(
            church=church,
            name=name,
            group_type=gtype,
            defaults={"department": dept},
        )
        if data.get("member_id"):
            member = get_object_or_404(Member, pk=data["member_id"], church=church)
            role = (data.get("role") or GroupMembership.Role.MEMBER).strip()
            if role not in {c[0] for c in GroupMembership.Role.choices}:
                role = GroupMembership.Role.MEMBER
            GroupMembership.objects.get_or_create(
                member=member,
                group=group,
                is_active=True,
                defaults={"role": role, "valid_from": timezone.localdate()},
            )
        return JsonResponse(
            {
                "group": {
                    "id": group.id,
                    "name": group.name,
                    "group_type": group.group_type,
                    "group_type_label": group.get_group_type_display(),
                }
            },
            status=201,
        )

    groups = [
        {
            "id": g.id,
            "name": g.name,
            "group_type": g.group_type,
            "group_type_label": g.get_group_type_display(),
            "department_id": g.department_id,
            "member_count": g.memberships.filter(is_active=True).count(),
        }
        for g in ChurchGroup.objects.filter(church=church, is_active=True)[:100]
    ]
    return JsonResponse({"groups": groups})


@require_http_methods(["GET", "POST"])
@api_login_required
def api_member_imports(request):
    if not can_import_members(request.user):
        return JsonResponse({"detail": "교적 가져오기 권한이 없습니다."}, status=403)
    church = get_or_create_default_church()

    if request.method == "POST":
        upload = request.FILES.get("file")
        if upload is None:
            return JsonResponse({"detail": "업로드할 CSV 또는 XLSX 파일을 선택해 주세요."}, status=400)
        try:
            batch = stage_member_import(
                actor=request.user,
                filename=upload.name,
                raw_bytes=upload.read(),
                church=church,
                request=request,
            )
        except ValueError as exc:
            return JsonResponse({"detail": str(exc)}, status=400)
        return JsonResponse(
            {
                "batch": {
                    "id": batch.id,
                    "filename": batch.filename,
                    "status": batch.status,
                    "summary": batch.summary_json,
                    "rows": [
                        {
                            "id": r.id,
                            "row_number": r.row_number,
                            "name": (r.raw_data_json or {}).get("name", ""),
                            "member_no": (r.raw_data_json or {}).get("member_no", ""),
                            "duplicate_member_id": r.duplicate_member_id,
                            "errors": r.validation_errors_json,
                            "resolution": r.resolution,
                        }
                        for r in batch.rows.all()[:100]
                    ],
                }
            },
            status=201,
        )

    batches = [
        {
            "id": b.id,
            "filename": b.filename,
            "status": b.status,
            "summary": b.summary_json,
            "created_at": b.created_at.isoformat(),
        }
        for b in MemberImportBatch.objects.filter(church=church)[:20]
    ]
    return JsonResponse({"batches": batches})


@require_POST
@api_login_required
def api_member_import_apply(request, batch_id: int):
    if not can_import_members(request.user):
        return JsonResponse({"detail": "교적 가져오기 반영 권한이 없습니다."}, status=403)
    church = get_or_create_default_church()
    batch = get_object_or_404(MemberImportBatch, pk=batch_id, church=church)
    result = apply_member_import_batch(actor=request.user, batch=batch, request=request)
    return JsonResponse({"batch_id": batch.id, "status": batch.status, **result})


@require_http_methods(["GET", "PATCH"])
@api_login_required
def api_member_newcomer(request, member_id: int):
    if not can_manage_members(request.user):
        return JsonResponse({"detail": "새가족 단계 관리 권한이 없습니다."}, status=403)
    church = get_or_create_default_church()
    member = get_object_or_404(Member, pk=member_id, church=church)
    track, _ = NewcomerTrack.objects.get_or_create(member=member)

    if request.method == "PATCH":
        data = _json_body(request)
        stage = (data.get("stage") or track.stage).strip()
        if stage not in {c[0] for c in NewcomerTrack.Stage.choices}:
            return JsonResponse({"detail": "유효하지 않은 새가족 단계입니다."}, status=400)
        track.stage = stage
        if "notes" in data:
            track.notes = (data.get("notes") or "").strip()
        if data.get("assigned_guide_id"):
            guide = get_object_or_404(Member, pk=data["assigned_guide_id"], church=church)
            track.assigned_guide = guide
        track.save()
        if stage in {NewcomerTrack.Stage.REGISTERED, NewcomerTrack.Stage.GROUP_ASSIGNED} and member.status == Member.Status.NEWCOMER:
            member.status = Member.Status.ACTIVE
            member.save(update_fields=["status", "updated_at"])

    return JsonResponse(
        {
            "newcomer": {
                "member_id": member.id,
                "stage": track.stage,
                "stage_label": track.get_stage_display(),
                "assigned_guide_id": track.assigned_guide_id,
                "notes": track.notes,
                "updated_at": track.updated_at.isoformat(),
            }
        }
    )


@require_http_methods(["GET", "POST"])
@api_login_required
def api_attendance(request):
    if not can_manage_members(request.user):
        return JsonResponse({"detail": "출석 관리 권한이 없습니다."}, status=403)
    church = get_or_create_default_church()

    if request.method == "POST":
        data = _json_body(request)
        title = (data.get("title") or "").strip()
        if not title:
            return JsonResponse({"detail": "출석 모임명은 필수입니다."}, status=400)
        raw_date = (data.get("event_date") or "").strip()
        try:
            ev_date = date.fromisoformat(raw_date) if raw_date else timezone.localdate()
        except ValueError:
            return JsonResponse({"detail": "출석 일자 형식이 올바르지 않습니다 (YYYY-MM-DD)."}, status=400)
        stype = (data.get("session_type") or AttendanceSession.SessionType.WORSHIP).strip()
        if stype not in {c[0] for c in AttendanceSession.SessionType.choices}:
            stype = AttendanceSession.SessionType.WORSHIP

        group = (
            get_object_or_404(ChurchGroup, pk=data["group_id"], church=church)
            if data.get("group_id")
            else None
        )
        session = AttendanceSession.objects.create(
            church=church,
            group=group,
            event_date=ev_date,
            session_type=stype,
            title=title,
            created_by=request.user,
        )
        saved_count = 0
        for rec in data.get("records") or []:
            member = Member.objects.filter(pk=rec.get("member_id"), church=church).first()
            if not member:
                continue
            rstatus = (rec.get("status") or AttendanceRecord.Status.PRESENT).strip()
            if rstatus not in {c[0] for c in AttendanceRecord.Status.choices}:
                rstatus = AttendanceRecord.Status.PRESENT
            AttendanceRecord.objects.update_or_create(
                session=session,
                member=member,
                defaults={
                    "status": rstatus,
                    "note": (rec.get("note") or "").strip()[:200],
                    "updated_by": request.user,
                },
            )
            saved_count += 1

        record_audit(
            actor=request.user,
            action="MEMBER_ATTENDANCE_RECORD",
            target_type="AttendanceSession",
            target_id=str(session.id),
            request=request,
            metadata={"event_date": ev_date.isoformat(), "record_count": saved_count},
        )
        return JsonResponse(
            {
                "session": {
                    "id": session.id,
                    "title": session.title,
                    "event_date": session.event_date.isoformat(),
                    "session_type": session.session_type,
                    "record_count": saved_count,
                }
            },
            status=201,
        )

    sessions = [
        {
            "id": s.id,
            "title": s.title,
            "event_date": s.event_date.isoformat(),
            "session_type": s.session_type,
            "session_type_label": s.get_session_type_display(),
            "present_count": s.records.filter(status=AttendanceRecord.Status.PRESENT).count(),
            "total_count": s.records.count(),
        }
        for s in AttendanceSession.objects.filter(church=church)[:30]
    ]
    return JsonResponse({"sessions": sessions})


@require_http_methods(["GET", "POST"])
@api_login_required
def api_pastoral_care(request):
    if not can_manage_pastoral_care(request.user):
        return JsonResponse({"detail": "목양/심방/상담 기록 열람 권한이 없습니다."}, status=403)
    church = get_or_create_default_church()

    if request.method == "POST":
        data = _json_body(request)
        member = get_object_or_404(Member, pk=data.get("member_id"), church=church)
        note = (data.get("protected_note") or "").strip()
        if not note:
            return JsonResponse({"detail": "목양 기록 내용은 필수입니다."}, status=400)
        care_type = (data.get("care_type") or PastoralCare.CareType.VISIT).strip()
        if care_type not in {c[0] for c in PastoralCare.CareType.choices}:
            care_type = PastoralCare.CareType.VISIT
        visibility = (data.get("visibility") or PastoralCare.Visibility.PASTOR_ONLY).strip()
        if visibility not in {c[0] for c in PastoralCare.Visibility.choices}:
            visibility = PastoralCare.Visibility.PASTOR_ONLY
        raw_date = (data.get("event_date") or "").strip()
        try:
            ev_date = date.fromisoformat(raw_date) if raw_date else timezone.localdate()
        except ValueError:
            return JsonResponse({"detail": "일자 형식이 올바르지 않습니다 (YYYY-MM-DD)."}, status=400)

        care = PastoralCare.objects.create(
            member=member,
            assigned_staff=request.user,
            care_type=care_type,
            visibility=visibility,
            event_date=ev_date,
            protected_note=note,
        )
        # 감사로그에 민감 목양 원문을 절대 기록하지 않는다.
        record_audit(
            actor=request.user,
            action="PASTORAL_CARE_CREATE",
            target_type="PastoralCare",
            target_id=str(care.id),
            request=request,
            metadata={"care_type": care_type, "visibility": visibility},
        )
        return JsonResponse(
            {
                "care": {
                    "id": care.id,
                    "member_id": care.member_id,
                    "member_name": care.member.name,
                    "care_type": care.care_type,
                    "care_type_label": care.get_care_type_display(),
                    "visibility": care.visibility,
                    "event_date": care.event_date.isoformat(),
                    "protected_note": care.protected_note,
                }
            },
            status=201,
        )

    qs = PastoralCare.objects.filter(member__church=church).select_related("member", "assigned_staff")[:50]
    items = [
        {
            "id": c.id,
            "member_id": c.member_id,
            "member_name": c.member.name,
            "care_type": c.care_type,
            "care_type_label": c.get_care_type_display(),
            "visibility": c.visibility,
            "visibility_label": c.get_visibility_display(),
            "event_date": c.event_date.isoformat(),
            "protected_note": c.protected_note,
        }
        for c in qs
        if can_view_pastoral_care(request.user, c)
    ]
    return JsonResponse({"cares": items})
