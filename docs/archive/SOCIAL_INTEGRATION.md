# Hanabok Social — SNS 통합 (`SOCIAL_INTEGRATION.md`)

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

## 1. 지원 채널 및 공식 API 원칙
- **YouTube**: YouTube Data API v3 및 공식 IFrame Embed(`https://www.youtube-nocookie.com/embed/<id>`) 사용. 홈페이지를 열 때마다 외부 API를 호출하지 않고 DB(`SocialPostReference`) 캐시 기반으로 표시하며, 영상을 무단 다운로드/재배포하지 않는다.
- **Instagram**: 공식 공개 게시물 URL(`https://www.instagram.com/p/...`, `/reel/...`) 등록 및 원본 이동/허용 oEmbed 방식만 사용한다. 비공식 스크래핑 및 로그인 우회는 절대 금지한다.
- **향후 확장(Social Provider Adapter)**: Facebook, Threads, 네이버 블로그, 카카오톡 공식 채널.

## 2. 장애 격리 및 보안
- SNS API 키/토큰은 서버 환경변수에만 보관하고 브라우저에 노출하지 않는다.
- SNS 연동 실패 또는 게시물 미등록 상태에서도 교회 홈페이지 전체는 정상 동작한다.
- 허용된 공식 도메인(`youtube.com`, `youtu.be`, `instagram.com`) 외 임베드 URL은 서버에서 차단한다.
