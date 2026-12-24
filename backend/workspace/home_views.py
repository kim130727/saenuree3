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
    "instagram": {"instagram.com", "www.instagram.com", "m.instagram.com"},
    "facebook": {"facebook.com", "www.facebook.com", "fb.com"},
    "threads": {"threads.net", "www.threads.net"},
    "naver_blog": {"blog.naver.com", "m.blog.naver.com"},
    "kakao": {"pf.kakao.com"},
}

_YT_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
_IG_SHORTCODE_RE = re.compile(r"^[A-Za-z0-9_-]{5,40}$")


def _can_manage_cms(user) -> bool:
    if is_workspace_admin(user):
        return True
    roles = set(get_user_roles(user))
    return bool(roles & {"SYSTEM_ADMIN", "CHURCH_ADMIN", "PASTOR", "MINISTER", "CHAIR"})


def _extract_youtube_id(url: str) -> str:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if host == "youtu.be":
        cand = parsed.path.strip("/").split("/")[0]
        return cand if _YT_ID_RE.match(cand) else ""
    if "youtube.com" in host:
        if parsed.path.startswith(("/shorts/", "/embed/", "/live/")):
            parts = parsed.path.strip("/").split("/")
            cand = parts[1] if len(parts) > 1 else ""
            return cand if _YT_ID_RE.match(cand) else ""
        q = parse_qs(parsed.query)
        cand = (q.get("v") or [""])[0]
        return cand if _YT_ID_RE.match(cand) else ""
    return ""


def _extract_instagram_embed_id(url: str) -> str:
    parsed = urlparse(url)
    parts = [p for p in parsed.path.strip("/").split("/") if p]
    # /reel/<id>, /reels/<id>, /p/<id> 또는 /<username>/reel/<id>, /<username>/p/<id>
    for idx, seg in enumerate(parts):
        if seg in {"reel", "reels", "p"} and idx + 1 < len(parts):
            kind = "reel" if seg in {"reel", "reels"} else "p"
            shortcode = parts[idx + 1]
            if _IG_SHORTCODE_RE.match(shortcode):
                return f"{kind}/{shortcode}"
    return ""


def _validate_social_url(provider: str, url: str) -> str:
    cleaned = (url or "").strip()
    parsed = urlparse(cleaned)
    if len(cleaned) > 500 or "\\" in cleaned or any(c.isspace() for c in cleaned):
        raise ValueError("공식 SNS 주소를 확인해 주세요.")
    if parsed.scheme != "https":
        raise ValueError("SNS 링크는 반드시 HTTPS 주소여야 합니다.")
    allowed = ALLOWED_SOCIAL_HOSTS.get(provider)
    if not allowed or parsed.netloc.lower() not in allowed:
        raise ValueError(f"허용된 공식 {provider} 도메인이 아닙니다.")
    return cleaned


@require_GET
def api_public_home(request):
    """
    비로그인 방문자용 Hanabok Home 공개 API.
    내부 문서·비공개 회의·결재 정보는 절대 포함하지 않는다.
    """
    church = get_or_create_default_church()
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
        embed_id = p.embed_id
        if not embed_id:
            if p.provider == SocialAccount.Provider.YOUTUBE:
                embed_id = _extract_youtube_id(p.external_url)
            elif p.provider == SocialAccount.Provider.INSTAGRAM:
                embed_id = _extract_instagram_embed_id(p.external_url)
        return {
            "id": p.id,
            "provider": p.provider,
            "provider_label": p.get_provider_display(),
            "title": p.title,
            "external_url": p.external_url,
            "embed_id": embed_id,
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

    raw_url = str(payload.get("external_url") or "").strip()
    title = str(payload.get("title") or "").strip()
    provider = str(payload.get("provider") or "").strip().lower()
    if len(title) > 255:
        return JsonResponse({"detail": "제목은 255자까지 입력할 수 있습니다."}, status=400)

    try:
        if not provider:
            host = urlparse(raw_url).netloc.lower()
            provider = next((key for key in ("youtube", "instagram")
                             if host in ALLOWED_SOCIAL_HOSTS[key]), "")
            if not provider:
                raise ValueError("YouTube 또는 Instagram 공식 주소를 입력해 주세요.")
        valid_url = _validate_social_url(provider, raw_url)
    except ValueError as exc:
        return JsonResponse({"detail": str(exc)}, status=400)

    if provider == "youtube":
        embed_id = _extract_youtube_id(valid_url)
    elif provider == "instagram":
        embed_id = _extract_instagram_embed_id(valid_url)
    else:
        embed_id = ""
    posts = SocialPostReference.objects.filter(church=church)
    editing = "id" in payload
    if editing:
        if type(payload["id"]) is not int or not 0 < payload["id"] < 2**63:
            return JsonResponse({"detail": "잘못된 게시물 번호입니다."}, status=400)
        post = get_object_or_404(posts, pk=payload["id"])
        posts = posts.exclude(pk=post.pk)
    else:
        post = SocialPostReference(church=church, published_at=timezone.now(),
                                   is_featured=bool(payload.get("is_featured", True)))
    matches = posts.filter(provider=provider)
    if matches.filter(**({"embed_id": embed_id} if embed_id else {"external_url": valid_url})).exists():
        return JsonResponse({"detail": "이미 등록된 주소입니다."}, status=409)
    post.provider = provider
    default_title = (
        "새누리3교회 Instagram 릴스"
        if provider == "instagram" and embed_id.startswith("reel/")
        else f"새누리3교회 {post.get_provider_display()}"
    )
    post.title = title or default_title
    post.external_url = valid_url
    post.embed_id = embed_id
    post.save()
    record_audit(
        actor=request.user,
        action="SOCIAL_POST_EDIT" if editing else "SOCIAL_POST_ADD",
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
        status=200 if editing else 201,
    )


import hmac
import os

from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST

from .social_sync import sync_all_social_feeds


@require_POST
@api_login_required
def api_cms_social_sync(request):
    if not _can_manage_cms(request.user):
        return JsonResponse({"detail": "SNS 자동 동기화 권한이 없습니다."}, status=403)
    church = get_or_create_default_church()
    result = sync_all_social_feeds(church, actor=request.user, request=request, max_items=3)
    return JsonResponse({"ok": True, "result": result})


@csrf_exempt
@require_POST
def api_cms_social_sync_cron(request):
    """GitHub Actions 등 외부 스케줄러용 Bearer 토큰 기반 SNS 자동 동기화 엔드포인트."""
    expected = (os.getenv("SOCIAL_SYNC_SECRET") or "").strip()
    if not expected:
        return JsonResponse({"detail": "SOCIAL_SYNC_SECRET이 설정되지 않았습니다."}, status=503)
    auth_header = (request.headers.get("Authorization") or "").strip()
    token = auth_header[7:].strip() if auth_header.startswith("Bearer ") else ""
    if not token or not hmac.compare_digest(expected, token):
        return JsonResponse({"detail": "인증 토큰이 유효하지 않습니다."}, status=403)

    church = get_or_create_default_church()
    result = sync_all_social_feeds(church, actor=None, request=request, max_items=3)
    return JsonResponse({"ok": True, "result": result})


@require_http_methods(["DELETE"])
@api_login_required
def api_cms_social_post_delete(request, post_id: int):
    if not _can_manage_cms(request.user):
        return JsonResponse({"detail": "SNS 콘텐츠 관리 권한이 없습니다."}, status=403)
    church = get_or_create_default_church()
    post = get_object_or_404(SocialPostReference, church=church, pk=post_id)
    provider = post.provider
    post.delete()
    record_audit(
        actor=request.user,
        action="SOCIAL_POST_DELETE",
        target_type="SocialPostReference",
        target_id=str(post_id),
        request=request,
        metadata={"provider": provider},
    )
    return JsonResponse({"ok": True, "deleted_id": post_id})
