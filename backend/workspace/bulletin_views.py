from __future__ import annotations

import html
import re
from datetime import date, datetime

from django.contrib.auth import get_user_model
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.http import require_GET, require_http_methods

from .api_views import _parse_json_body, _user_display_name, api_login_required
from .models import Bulletin, Notification, OfficeDocument
from .permissions import get_user_roles, is_workspace_admin
from .services import get_or_create_default_church, record_audit

User = get_user_model()

_SCRIPT_TAG_RE = re.compile(r"<\s*script[^>]*>.*?<\s*/\s*script\s*>", re.IGNORECASE | re.DOTALL)
_EVENT_ATTR_RE = re.compile(r"\s+on[a-z]+\s*=\s*(\"[^\"]*\"|'[^']*'|[^\s>]+)", re.IGNORECASE)
_JS_URI_RE = re.compile(r"javascript\s*:", re.IGNORECASE)


def sanitize_bulletin_html(raw_html: str) -> str:
    """서버 측 HTML 전자주보 기본 XSS 정제 (클라이언트 DOMPurify와 이중 방어)"""
    cleaned = _SCRIPT_TAG_RE.sub("", raw_html or "")
    cleaned = _EVENT_ATTR_RE.sub("", cleaned)
    cleaned = _JS_URI_RE.sub("", cleaned)
    return cleaned


def render_structured_bulletin_html(b: Bulletin) -> str:
    """구조화 주보 데이터로부터 모바일 친화적이고 안전한 HTML 전자주보를 생성한다."""
    order_html = "".join(
        f"<li><strong>{html.escape(str(item.get('category', '')))}</strong> "
        f"{html.escape(str(item.get('title', '')))} "
        f"<span class='assignee'>{html.escape(str(item.get('assignee', '')))}</span></li>"
        for item in (b.worship_order_json or [])
        if isinstance(item, dict)
    )
    hymns_html = "".join(
        f"<li>{html.escape(str(h.get('title', h) if isinstance(h, dict) else h))}</li>"
        for h in (b.hymns_json or [])
    )
    ann_html = "".join(
        f"<li><strong>{html.escape(str(a.get('title', '')))}</strong>"
        f"{(': ' + html.escape(str(a.get('body', '')))) if isinstance(a, dict) and a.get('body') else ''}</li>"
        if isinstance(a, dict)
        else f"<li>{html.escape(str(a))}</li>"
        for a in (b.announcements_json or [])
    )

    parts = [
        f"<article class='church-bulletin'>",
        f"<header><h1>{html.escape(b.title)}</h1>"
        f"<p>{html.escape(b.service_date.isoformat())} · {html.escape(b.service_type)}</p></header>",
    ]
    if b.sermon_title or b.scripture:
        parts.append(
            "<section class='sermon'>"
            f"<h2>말씀</h2>"
            f"<h3>{html.escape(b.sermon_title)}</h3>"
            f"<p>{html.escape(b.scripture)} · {html.escape(b.preacher)}</p>"
            "</section>"
        )
    if order_html:
        parts.append(f"<section class='order'><h2>예배 순서</h2><ol>{order_html}</ol></section>")
    if hymns_html:
        parts.append(f"<section class='hymns'><h2>찬양</h2><ul>{hymns_html}</ul></section>")
    if ann_html:
        parts.append(f"<section class='announcements'><h2>교회 소식</h2><ul>{ann_html}</ul></section>")
    if b.meditation_text:
        parts.append(
            f"<section class='meditation'><h2>묵상 나눔</h2><p>{html.escape(b.meditation_text)}</p></section>"
        )
    parts.append("</article>")
    return sanitize_bulletin_html("".join(parts))


def _can_manage_bulletin(user) -> bool:
    if is_workspace_admin(user):
        return True
    roles = set(get_user_roles(user))
    return bool(roles & {"SYSTEM_ADMIN", "CHURCH_ADMIN", "PASTOR", "MINISTER", "CHAIR"})


def _promote_due_scheduled_bulletins(church) -> None:
    now = timezone.now()
    Bulletin.objects.filter(
        church=church,
        status=Bulletin.Status.SCHEDULED,
        scheduled_at__lte=now,
    ).update(status=Bulletin.Status.PUBLISHED, published_at=now)


def _serialize_bulletin(b: Bulletin, *, public_view: bool = False) -> dict:
    payload = {
        "id": b.id,
        "service_date": b.service_date.isoformat(),
        "service_type": b.service_type,
        "title": b.title,
        "mode": b.mode,
        "status": b.status,
        "status_label": b.get_status_display(),
        "is_public": b.is_public,
        "version": b.version,
        "sermon_title": b.sermon_title,
        "preacher": b.preacher,
        "scripture": b.scripture,
        "prayer_leader": b.prayer_leader,
        "offering_guide": b.offering_guide,
        "worship_order": b.worship_order_json,
        "hymns": b.hymns_json,
        "announcements": b.announcements_json,
        "meditation_text": b.meditation_text,
        "video_url": b.video_url,
        "public_html": b.public_html or render_structured_bulletin_html(b),
        "published_at": b.published_at.isoformat() if b.published_at else None,
        "public_path": f"/bulletin/{b.service_date.isoformat()}",
    }
    if not public_view:
        payload["source_document_id"] = b.source_document_id
        payload["approval_document_id"] = b.approval_document_id
        payload["scheduled_at"] = b.scheduled_at.isoformat() if b.scheduled_at else None
        payload["created_by"] = _user_display_name(b.created_by)
        payload["updated_at"] = b.updated_at.isoformat()
    return payload


@require_GET
def api_public_bulletin_latest(request):
    """비로그인 공개 최신 전자주보 (PUBLISHED + is_public=True만 허용)"""
    church = get_or_create_default_church()
    _promote_due_scheduled_bulletins(church)
    bulletin = (
        Bulletin.objects.filter(
            church=church,
            status=Bulletin.Status.PUBLISHED,
            is_public=True,
        )
        .order_by("-service_date", "-version")
        .first()
    )
    if not bulletin:
        return JsonResponse({"bulletin": None})
    return JsonResponse({"bulletin": _serialize_bulletin(bulletin, public_view=True)})


@require_GET
def api_public_bulletin_by_date(request, service_date: str):
    church = get_or_create_default_church()
    _promote_due_scheduled_bulletins(church)
    try:
        dt = date.fromisoformat(service_date)
    except ValueError:
        return JsonResponse({"detail": "날짜 형식은 YYYY-MM-DD여야 합니다."}, status=400)
    bulletin = (
        Bulletin.objects.filter(
            church=church,
            service_date=dt,
            status=Bulletin.Status.PUBLISHED,
            is_public=True,
        )
        .order_by("-version")
        .first()
    )
    if not bulletin:
        return JsonResponse({"detail": "해당 일자의 공개 주보를 찾을 수 없습니다."}, status=404)
    return JsonResponse({"bulletin": _serialize_bulletin(bulletin, public_view=True)})


@require_GET
def api_public_bulletin_archive(request):
    church = get_or_create_default_church()
    _promote_due_scheduled_bulletins(church)
    qs = Bulletin.objects.filter(
        church=church,
        status=Bulletin.Status.PUBLISHED,
        is_public=True,
    )
    year = request.GET.get("year")
    if year and year.isdigit():
        qs = qs.filter(service_date__year=int(year))
    q = (request.GET.get("q") or "").strip()
    if q:
        qs = qs.filter(title__icontains=q) | qs.filter(sermon_title__icontains=q)
    return JsonResponse({"bulletins": [_serialize_bulletin(b, public_view=True) for b in qs[:50]]})


@require_http_methods(["GET", "POST"])
@api_login_required
def api_bulletins(request):
    church = get_or_create_default_church()
    _promote_due_scheduled_bulletins(church)

    if request.method == "GET":
        qs = Bulletin.objects.filter(church=church).select_related("created_by", "created_by__profile")
        if not _can_manage_bulletin(request.user):
            qs = qs.filter(status=Bulletin.Status.PUBLISHED)
        return JsonResponse(
            {
                "can_manage": _can_manage_bulletin(request.user),
                "bulletins": [_serialize_bulletin(b) for b in qs[:40]],
            }
        )

    if not _can_manage_bulletin(request.user):
        return JsonResponse({"detail": "주보 작성 권한이 없습니다."}, status=403)

    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    service_date_raw = (payload.get("service_date") or "").strip()
    title = (payload.get("title") or "").strip()
    if not service_date_raw or not title:
        return JsonResponse({"detail": "예배 일자와 주보 제목은 필수입니다."}, status=400)
    try:
        dt = date.fromisoformat(service_date_raw)
    except ValueError:
        return JsonResponse({"detail": "예배 일자는 YYYY-MM-DD 형식이어야 합니다."}, status=400)

    source_doc = None
    if payload.get("source_document_id"):
        source_doc = get_object_or_404(OfficeDocument, pk=payload["source_document_id"], is_deleted=False)

    # 초안 저장만으로 자동 발행되지 않도록 항상 DRAFT로 시작
    b = Bulletin(
        church=church,
        service_date=dt,
        service_type=(payload.get("service_type") or "주일예배").strip(),
        title=title,
        mode=payload.get("mode") or Bulletin.Mode.STRUCTURED,
        status=Bulletin.Status.DRAFT,
        is_public=bool(payload.get("is_public", True)),
        sermon_title=(payload.get("sermon_title") or "").strip(),
        preacher=(payload.get("preacher") or "").strip(),
        scripture=(payload.get("scripture") or "").strip(),
        prayer_leader=(payload.get("prayer_leader") or "").strip(),
        offering_guide=(payload.get("offering_guide") or "").strip(),
        worship_order_json=payload.get("worship_order") or [],
        hymns_json=payload.get("hymns") or [],
        announcements_json=payload.get("announcements") or [],
        meditation_text=payload.get("meditation_text", ""),
        video_url=(payload.get("video_url") or "").strip(),
        source_document=source_doc,
        created_by=request.user,
    )
    raw_html = payload.get("custom_html")
    b.public_html = sanitize_bulletin_html(raw_html) if raw_html else render_structured_bulletin_html(b)
    b.save()

    record_audit(
        actor=request.user,
        action="BULLETIN_CREATE",
        target_type="Bulletin",
        target_id=str(b.id),
        request=request,
    )
    return JsonResponse({"bulletin": _serialize_bulletin(b)}, status=201)


@require_http_methods(["POST"])
@api_login_required
def api_bulletin_transition(request, bulletin_id: int):
    if not _can_manage_bulletin(request.user):
        return JsonResponse({"detail": "주보 발행 관리 권한이 없습니다."}, status=403)

    b = get_object_or_404(Bulletin, pk=bulletin_id)
    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    next_status = (payload.get("status") or "").strip().upper()
    valid_statuses = {c[0] for c in Bulletin.Status.choices}
    if next_status not in valid_statuses:
        return JsonResponse({"detail": "유효하지 않은 발행 상태입니다."}, status=400)

    b.status = next_status
    if next_status == Bulletin.Status.SCHEDULED and payload.get("scheduled_at"):
        try:
            b.scheduled_at = datetime.fromisoformat(payload["scheduled_at"])
        except ValueError:
            return JsonResponse({"detail": "예약 시각 형식이 올바르지 않습니다."}, status=400)
    elif next_status == Bulletin.Status.PUBLISHED:
        b.published_at = timezone.now()
        b.public_html = sanitize_bulletin_html(b.public_html or render_structured_bulletin_html(b))

    b.save()

    # 주보 발행 시 활성 회원에게 앱 내 알림 생성
    if next_status == Bulletin.Status.PUBLISHED:
        active_users = User.objects.filter(is_active=True)[:200]
        Notification.objects.bulk_create(
            [
                Notification(
                    recipient=u,
                    category=Notification.Category.BULLETIN_PUBLISHED,
                    title=f"새 전자주보 발행: {b.title}",
                    message=f"{b.service_date.isoformat()} {b.service_type} 전자주보가 게시되었습니다.",
                    link_url=f"/bulletin/{b.service_date.isoformat()}",
                )
                for u in active_users
            ]
        )

    record_audit(
        actor=request.user,
        action=f"BULLETIN_STATUS_{next_status}",
        target_type="Bulletin",
        target_id=str(b.id),
        request=request,
    )
    return JsonResponse({"bulletin": _serialize_bulletin(b)})
