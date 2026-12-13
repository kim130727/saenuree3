from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from urllib.parse import urlparse


@dataclass(frozen=True)
class MeetingProviderCapabilities:
    provider: str
    display_name: str
    supports_join_link: bool
    supports_auto_create: bool
    supports_iframe_embed: bool
    supports_attendance_api: bool


class MeetingProviderAdapter(ABC):
    @abstractmethod
    def get_capabilities(self) -> MeetingProviderCapabilities:
        raise NotImplementedError

    @abstractmethod
    def validate_link(self, url: str) -> str:
        raise NotImplementedError

    def get_join_url(self, url: str) -> str:
        return self.validate_link(url)


class WhaleOnProviderAdapter(MeetingProviderAdapter):
    """
    네이버 웨일온 공식 회의 참여 링크 어댑터.
    - 공식 HTTPS 도메인(whaleon.us, whaleon.naver.com)만 허용하여 악성 링크 차단.
    - 외부 앱용 회의 자동 생성·내부 임베드·출석 API는 미지원으로 명시 표기.
    """

    ALLOWED_HOSTS = {"whaleon.us", "www.whaleon.us", "whaleon.naver.com"}

    def get_capabilities(self) -> MeetingProviderCapabilities:
        return MeetingProviderCapabilities(
            provider="whaleon",
            display_name="네이버 웨일온",
            supports_join_link=True,
            supports_auto_create=False,
            supports_iframe_embed=False,
            supports_attendance_api=False,
        )

    def validate_link(self, url: str) -> str:
        cleaned = (url or "").strip()
        parsed = urlparse(cleaned)
        if parsed.scheme != "https":
            raise ValueError("화상회의 링크는 반드시 HTTPS 주소여야 합니다.")
        host = (parsed.hostname or "").lower()
        if host not in self.ALLOWED_HOSTS:
            raise ValueError(
                "공식 네이버 웨일온 도메인(https://whaleon.us 또는 https://whaleon.naver.com) 링크만 등록할 수 있습니다."
            )
        return cleaned


def get_meeting_provider_adapter(provider: str = "whaleon") -> MeetingProviderAdapter:
    if provider == "whaleon":
        return WhaleOnProviderAdapter()
    raise ValueError(f"현재 지원하지 않는 화상회의 서비스입니다: {provider}")
