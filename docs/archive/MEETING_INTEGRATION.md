# Hanabok Meeting — 네이버 웨일온 화상회의 연동 (`MEETING_INTEGRATION.md`)

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

## 1. 기본 원칙 (예배 화면 송출과 명확히 분리)
- 초기 화상회의는 **네이버 웨일온(Naver Whale ON)** 공식 회의 참여 링크 연동을 기본으로 사용한다.
- 네이버 웨일온은 외부 웹앱용 공개 회의 자동 생성 API/SDK나 내부 iframe 임베딩, 자동 출석 조회 API를 공식 제공하지 않으므로, `WhaleOnProviderAdapter.get_capabilities()`에 이를 명시적으로 `False`로 표기하고 미지원 기능을 구현했다고 표시하지 않는다.

## 2. Meeting Provider Adapter (`backend/workspace/meetings/adapter.py`)
- 공통 인터페이스: `register_room`, `get_join_url`, `get_capabilities`, `validate_link`, `create_meeting`, `get_attendance`
- **보안 검증**: `WhaleOnProviderAdapter.validate_link()`는 `https://whaleon.us/...`, `https://whaleon.naver.com/...` 등 공식 HTTPS 도메인만 허용해 악성 링크를 차단한다.
- 비공개 회의 링크와 비밀번호 힌트는 로그인한 권한자(부서 소속/참여 대상)에게만 제공하며 공개 홈페이지에 절대 노출하지 않는다.

## 3. 향후 확장 후보
- 자체 인앱 임베딩이 필요해지면 `jitsi/jitsi-meet` + `@jitsi/react-sdk` (Apache-2.0) 어댑터를 추가 검토한다(초기에는 자체 Jitsi 서버 미설치).
