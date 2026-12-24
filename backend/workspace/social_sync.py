from __future__ import annotations

import json
import os
import re
import urllib.parse
import urllib.request
from datetime import datetime
from xml.etree import ElementTree as ET

from django.utils import timezone

from .models import Church, SocialPostReference
from .services import record_audit

DEFAULT_YOUTUBE_CHANNEL_ID = "UCtUu1Y2naUUmtgU2b5Qr3VA"  # https://www.youtube.com/@jinsan.lim.8354

_ATOM_NS = "{http://www.w3.org/2005/Atom}"
_YT_NS = "{http://www.youtube.com/xml/schemas/2015}"
_MEDIA_NS = "{http://search.yahoo.com/mrss/}"
_IG_SHORTCODE_RE = re.compile(r"/(reel|reels|p)/([A-Za-z0-9_-]{5,40})/?")


def _parse_iso_datetime(raw: str | None) -> datetime:
    text = (raw or "").strip()
    if not text:
        return timezone.now()
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
        if timezone.is_naive(dt):
            dt = timezone.make_aware(dt, timezone.utc)
        return dt
    except ValueError:
        return timezone.now()


def _fetch_bytes(url: str, timeout: int = 12) -> bytes:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "ChurchWorkspace-SocialSync/1.0"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def parse_youtube_rss(xml_bytes: bytes, *, max_items: int = 3) -> list[dict]:
    root = ET.fromstring(xml_bytes)
    items: list[dict] = []
    for entry in root.findall(f"{_ATOM_NS}entry")[:max_items]:
        vid_el = entry.find(f"{_YT_NS}videoId")
        video_id = (vid_el.text or "").strip() if vid_el is not None else ""
        if not video_id:
            continue
        title_el = entry.find(f"{_ATOM_NS}title")
        title = (title_el.text or "").strip() if title_el is not None else "새누리3교회 YouTube 영상"
        pub_el = entry.find(f"{_ATOM_NS}published")
        published_at = _parse_iso_datetime(pub_el.text if pub_el is not None else None)
        thumb_el = entry.find(f".//{_MEDIA_NS}thumbnail")
        thumb_url = thumb_el.attrib.get("url", "") if thumb_el is not None else ""
        items.append(
            {
                "embed_id": video_id,
                "title": title[:255],
                "external_url": f"https://www.youtube.com/watch?v={video_id}",
                "thumbnail_url": thumb_url[:300],
                "published_at": published_at,
            }
        )
    return items


def sync_youtube_feed(
    church: Church,
    *,
    channel_id: str | None = None,
    max_items: int = 3,
) -> dict:
    cid = (channel_id or os.getenv("YOUTUBE_CHANNEL_ID") or DEFAULT_YOUTUBE_CHANNEL_ID).strip()
    if not cid:
        return {"configured": False, "created": 0, "updated": 0, "detail": "YOUTUBE_CHANNEL_ID 미설정"}

    rss_url = f"https://www.youtube.com/feeds/videos.xml?channel_id={urllib.parse.quote(cid)}"
    try:
        xml_bytes = _fetch_bytes(rss_url)
        entries = parse_youtube_rss(xml_bytes, max_items=max_items)
    except Exception as exc:
        return {"configured": True, "created": 0, "updated": 0, "error": str(exc)}

    created = 0
    updated = 0
    for item in entries:
        existing = SocialPostReference.objects.filter(
            church=church, provider="youtube", embed_id=item["embed_id"]
        ).first()
        if existing is None:
            SocialPostReference.objects.create(
                church=church,
                provider="youtube",
                title=item["title"],
                external_url=item["external_url"],
                embed_id=item["embed_id"],
                thumbnail_url=item["thumbnail_url"],
                published_at=item["published_at"],
                is_featured=True,
            )
            created += 1
        else:
            changed = []
            if item["title"] and existing.title != item["title"]:
                existing.title = item["title"]
                changed.append("title")
            if item["thumbnail_url"] and existing.thumbnail_url != item["thumbnail_url"]:
                existing.thumbnail_url = item["thumbnail_url"]
                changed.append("thumbnail_url")
            if changed:
                existing.save(update_fields=changed)
                updated += 1

    return {
        "configured": True,
        "channel_id": cid,
        "fetched": len(entries),
        "created": created,
        "updated": updated,
    }


def _extract_ig_embed_id(permalink: str) -> str:
    m = _IG_SHORTCODE_RE.search(permalink or "")
    if not m:
        return ""
    kind = "p" if m.group(1) == "p" else "reel"
    return f"{kind}/{m.group(2)}"


def parse_instagram_media_payload(payload: dict, *, max_items: int = 3) -> list[dict]:
    raw_list = payload.get("data") or []
    # 릴스/영상 우선 정렬, 없으면 일반 게시물 포함
    reels_first = sorted(
        raw_list,
        key=lambda m: (
            0 if (m.get("media_type") in {"VIDEO", "REELS"} or "/reel/" in (m.get("permalink") or "")) else 1,
        ),
    )
    items: list[dict] = []
    for media in reels_first:
        permalink = (media.get("permalink") or "").strip()
        embed_id = _extract_ig_embed_id(permalink)
        if not permalink or not embed_id:
            continue
        caption = (media.get("caption") or "").strip().splitlines()[0] if media.get("caption") else ""
        default_title = "새누리3교회 Instagram 릴스" if embed_id.startswith("reel/") else "새누리3교회 Instagram"
        items.append(
            {
                "embed_id": embed_id,
                "title": (caption or default_title)[:255],
                "external_url": permalink[:300],
                "thumbnail_url": (media.get("thumbnail_url") or media.get("media_url") or "")[:300],
                "published_at": _parse_iso_datetime(media.get("timestamp")),
            }
        )
        if len(items) >= max_items:
            break
    return items


def sync_instagram_feed(
    church: Church,
    *,
    access_token: str | None = None,
    max_items: int = 3,
) -> dict:
    token = (access_token if access_token is not None else os.getenv("INSTAGRAM_ACCESS_TOKEN") or "").strip()
    if not token:
        return {
            "configured": False,
            "created": 0,
            "updated": 0,
            "detail": "INSTAGRAM_ACCESS_TOKEN 미설정 (Meta Graph API 토큰 설정 시 자동 동기화 활성화)",
        }

    ig_user_id = (os.getenv("INSTAGRAM_BUSINESS_ACCOUNT_ID") or "").strip()
    fields = "id,caption,media_type,permalink,thumbnail_url,media_url,timestamp"
    if ig_user_id:
        api_url = (
            f"https://graph.facebook.com/v21.0/{urllib.parse.quote(ig_user_id)}/media"
            f"?fields={fields}&limit=10&access_token={urllib.parse.quote(token)}"
        )
    else:
        api_url = (
            f"https://graph.instagram.com/me/media"
            f"?fields={fields}&limit=10&access_token={urllib.parse.quote(token)}"
        )

    try:
        payload = json.loads(_fetch_bytes(api_url).decode("utf-8"))
        entries = parse_instagram_media_payload(payload, max_items=max_items)
    except Exception as exc:
        return {"configured": True, "created": 0, "updated": 0, "error": str(exc)}

    created = 0
    updated = 0
    for item in entries:
        existing = SocialPostReference.objects.filter(
            church=church, provider="instagram", embed_id=item["embed_id"]
        ).first()
        if existing is None:
            SocialPostReference.objects.create(
                church=church,
                provider="instagram",
                title=item["title"],
                external_url=item["external_url"],
                embed_id=item["embed_id"],
                thumbnail_url=item["thumbnail_url"],
                published_at=item["published_at"],
                is_featured=True,
            )
            created += 1
        else:
            changed = []
            if item["title"] and existing.title != item["title"]:
                existing.title = item["title"]
                changed.append("title")
            if item["thumbnail_url"] and existing.thumbnail_url != item["thumbnail_url"]:
                existing.thumbnail_url = item["thumbnail_url"]
                changed.append("thumbnail_url")
            if changed:
                existing.save(update_fields=changed)
                updated += 1

    return {
        "configured": True,
        "fetched": len(entries),
        "created": created,
        "updated": updated,
    }


def sync_all_social_feeds(
    church: Church,
    *,
    actor=None,
    request=None,
    max_items: int = 3,
) -> dict:
    yt_result = sync_youtube_feed(church, max_items=max_items)
    ig_result = sync_instagram_feed(church, max_items=max_items)
    summary = {"youtube": yt_result, "instagram": ig_result}
    record_audit(
        actor=actor,
        action="SOCIAL_FEED_SYNC",
        target_type="Church",
        target_id=str(church.id),
        request=request,
        metadata=summary,
    )
    return summary
