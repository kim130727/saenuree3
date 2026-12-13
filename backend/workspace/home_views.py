from __future__ import annotations

import re
from urllib.parse import parse_qs, urlparse

from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.http import require_GET, require_http_methods

from .api_views import _parse_json_body, api_login_required
from .bulletin_views import _promote_due_scheduled_bulletins, _serialize_bulletin
from .models import Bulletin, HomePageSection, SocialAccount, SocialPostReference
from .permissions import get_user_roles, is_workspace_admin
from .services import get_or_create_default_church, record_audit

ALLOWED_SOCIAL_HOSTS = {
    "youtube": {"youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"},
    "instagram": {"instagram.com", "www.instagram.com"},
    "facebook": {"facebook.com", "www.facebook.com", "fb.com"},
    "threads": {"threads.net", "www.threads.net"},
    "naver_blog": {"blog.naver.com", "m.blog.naver.com"},
    "kakao": {"pf.kakao.com"},
}

_YT_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")


def _can_manage_cms(user) -> bool:
    if is_workspace_admin(user):
        return True
    roles = set(get_user_roles(user))
    return bool(roles & {"SYSTEM_ADMIN", "CHURCH_ADMIN", "PASTOR", "MINISTER"})


def _extract_youtube_id(url: str) -> str:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if host == "youtu.be":
        cand = parsed.path.strip("/").split("/")[0]
        return cand if _YT_ID_RE.match(cand) else ""
    if "youtube.com" in host:
        if parsed.path.startswith("/shorts/") or parsed.path.startswith("/embed/"):
            parts = parsed.path.strip("/").split("/")
            cand = parts[1] if len(parts) > 1 else ""
            return cand if _YT_ID_RE.match(cand) else ""
        q = parse_qs(parsed.query)
        cand = (q.get("v") or [""])[0]
        return cand if _YT_ID_RE.match(cand) else ""
    return ""


def _validate_social_url(provider: str, url: str) -> str:
    cleaned = (url or "").strip()
    parsed = urlparse(cleaned)
    if parsed.scheme != "https":
        raise ValueError("SNS 링크는 반드시 HTTPS 주소여야 합니다.")
    allowed = ALLOWED_SOCIAL_HOSTS.get(provider)
    if not allowed or (parsed.hostname or "").lower() not in allowed:
        raise ValueError(f"허용된 공식 {provider} 도메인이 아닙니다.")
    return cleaned


def _ensure_default_home_sections(church) -> None:
    if HomePageSection.objects.filter(church=church).exists():
        return
    defaults = [
        (
            HomePageSection.SectionType.HERO,
            f"{church.name}에 오신 것을 환영합니다",
            "말씀과 기도로 세상을 섬기는 건강한 공동체",
            "매주 주일예배 전자주보, 설교 영상, 사역 소식을 웹과 모바일에서 편리하게 확인하세요.",
            1,
        ),
        (
            HomePageSection.SectionType.WORSHIP_TIMES,
            "예배 시간 안내",
            "함께 모여 하나님을 예배합니다",
            "주일예배: 주일 오전 11:00\n수요예배: 수요일 오후 7:30\n금요기도회: 금요일 오후 8:30",
            2,
        ),
        (
            HomePageSection.SectionType.NEW_FAMILY,
            "새가족 안내 및 오시는 길",
            "처음 방문하신 분들을 진심으로 환영합니다",
            "예배 후 새가족실에서 따뜻한 다과와 함께 교회를 안내해 드립니다.",
            3,
        ),
    ]
    for stype, title, subtitle, body, order in defaults:
        HomePageSection.objects.create(
            church=church,
            section_type=stype,
            title=title,
            subtitle=subtitle,
            body=body,
            display_order=order,
            is_published=True,
        )


@require_GET
def api_public_home(request):
    """
    비로그인 방문자용 Church Home 공개 API.
    내부 문서·비공개 회의·결재 정보는 절대 포함하지 않는다.
    """
    church = get_or_create_default_church()
    _ensure_default_home_sections(church)
    _promote_due_scheduled_bulletins(church)

    sections = HomePageSection.objects.filter(church=church, is_published=True).order_by("display_order", "id")
    latest_bulletin = (
        Bulletin.objects.filter(
            church=church, status=Bulletin.Status.PUBLISHED, is_public=True
        )
        .order_by("-service_date", "-version")
        .first()
    )
    latest_posts = SocialPostReference.objects.filter(
        church=church, is_featured=True
    ).order_by("-published_at", "-created_at")[:18]
    youtube_posts = [p for p in latest_posts if p.provider == SocialAccount.Provider.YOUTUBE][:6]
    instagram_posts = [p for p in latest_posts if p.provider == SocialAccount.Provider.INSTAGRAM][:6]
    accounts = SocialAccount.objects.filter(church=church, is_active=True)

    def _pack_social(p: SocialPostReference) -> dict:
        return {
            "id": p.id,
            "provider": p.provider,
            "provider_label": p.get_provider_display(),
            "title": p.title,
            "external_url": p.external_url,
            "embed_id": p.embed_id,
            "thumbnail_url": p.thumbnail_url,
            "published_at": (p.published_at or p.created_at).isoformat(),
        }

    return JsonResponse(
        {
            "church": {"id": church.id, "name": church.name, "slug": church.slug},
            "sections": [
                {
                    "id": s.id,
                    "section_type": s.section_type,
                    "title": s.title,
                    "subtitle": s.subtitle,
                    "body": s.body,
                    "display_order": s.display_order,
                }
                for s in sections
            ],
            "latest_bulletin": _serialize_bulletin(latest_bulletin, public_view=True)
            if latest_bulletin
            else None,
            "social": {
                "accounts": [
                    {
                        "id": a.id,
                        "provider": a.provider,
                        "provider_label": a.get_provider_display(),
                        "channel_name": a.channel_name,
                        "channel_url": a.channel_url,
                    }
                    for a in accounts
                ],
                "latest_feed": [_pack_social(p) for p in latest_posts],
                "youtube": [_pack_social(p) for p in youtube_posts],
                "instagram": [_pack_social(p) for p in instagram_posts],
            },
        }
    )


@require_http_methods(["GET", "POST"])
@api_login_required
def api_cms_sections(request):
    church = get_or_create_default_church()
    _ensure_default_home_sections(church)

    if request.method == "GET":
        sections = HomePageSection.objects.filter(church=church).order_by("display_order", "id")
        return JsonResponse(
            {
                "can_manage": _can_manage_cms(request.user),
                "sections": [
                    {
                        "id": s.id,
                        "section_type": s.section_type,
                        "title": s.title,
                        "subtitle": s.subtitle,
                        "body": s.body,
                        "display_order": s.display_order,
                        "is_published": s.is_published,
                    }
                    for s in sections
                ],
            }
        )

    if not _can_manage_cms(request.user):
        return JsonResponse({"detail": "홈페이지 CMS 관리 권한이 없습니다."}, status=403)

    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    title = (payload.get("title") or "").strip()
    if not title:
        return JsonResponse({"detail": "섹션 제목은 필수입니다."}, status=400)

    section = HomePageSection.objects.create(
        church=church,
        section_type=payload.get("section_type") or HomePageSection.SectionType.NOTICE,
        title=title,
        subtitle=(payload.get("subtitle") or "").strip(),
        body=payload.get("body", ""),
        display_order=int(payload.get("display_order") or 10),
        is_published=bool(payload.get("is_published", True)),
        updated_by=request.user,
    )
    record_audit(
        actor=request.user,
        action="CMS_SECTION_CREATE",
        target_type="HomePageSection",
        target_id=str(section.id),
        request=request,
    )
    return JsonResponse({"id": section.id, "title": section.title}, status=201)


@require_http_methods(["GET", "POST"])
@api_login_required
def api_cms_social_posts(request):
    church = get_or_create_default_church()
    if request.method == "GET":
        posts = SocialPostReference.objects.filter(church=church)[:30]
        return JsonResponse(
            {
                "can_manage": _can_manage_cms(request.user),
                "posts": [
                    {
                        "id": p.id,
                        "provider": p.provider,
                        "title": p.title,
                        "external_url": p.external_url,
                        "embed_id": p.embed_id,
                        "is_featured": p.is_featured,
                    }
                    for p in posts
                ],
            }
        )

    if not _can_manage_cms(request.user):
        return JsonResponse({"detail": "SNS 콘텐츠 관리 권한이 없습니다."}, status=403)

    try:
        payload = _parse_json_body(request)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    provider = (payload.get("provider") or "youtube").strip().lower()
    title = (payload.get("title") or "").strip()
    raw_url = (payload.get("external_url") or "").strip()
    if not title or not raw_url:
        return JsonResponse({"detail": "제목과 공식 SNS URL은 필수입니다."}, status=400)

    try:
        valid_url = _validate_social_url(provider, raw_url)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    embed_id = _extract_youtube_id(valid_url) if provider == "youtube" else ""
    post = SocialPostReference.objects.create(
        church=church,
        provider=provider,
        title=title,
        external_url=valid_url,
        embed_id=embed_id,
        published_at=timezone.now(),
        is_featured=bool(payload.get("is_featured", True)),
    )
    record_audit(
        actor=request.user,
        action="SOCIAL_POST_ADD",
        target_type="SocialPostReference",
        target_id=str(post.id),
        request=request,
        metadata={"provider": provider},
    )
    return JsonResponse(
        {
            "post": {
                "id": post.id,
                "provider": post.provider,
                "title": post.title,
                "external_url": post.external_url,
                "embed_id": post.embed_id,
            }
        },
        status=201,
    )
