# Hanabok Home — 공개 교회 홈페이지 및 경량 CMS (`CHURCH_HOME_CMS.md`)

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

## 1. 공개 홈페이지와 내부 업무 공간 분리
- **공개 홈페이지 (`Hanabok Home`)**: 비로그인 방문자도 교회 소개, 예배 시간 안내, 이번 주 전자주보, 최근 설교 영상(YouTube), Instagram 공식 게시물, 교회 소식을 열람할 수 있다.
- **코드 분할 보장**: 공개 홈페이지를 열 때 `@rhwp/editor`, `exceljs`, `docx`, `pdf-lib` 등 무거운 오피스 청크는 절대 로드하지 않는다.
- **내부 업무 공간 (`Hanabok Workspace`)**: 로그인한 성도·사역자·관리자만 접근하며 모든 API에서 서버 측 권한을 검사한다.

## 2. CMS 설계 (경량 Django CMS 우선 채택)
- `wagtail/wagtail` (BSD-3-Clause)을 검토했으나, 기존 `eapproval` 회원·권한 체계와의 중복 및 운영 복잡도를 피하기 위해 Phase A에서는 `HomePageSection` + `SocialAccount` + `SocialPostReference` 기반 **경량 Django CMS**를 우선 구현한다.
- 향후 대형 멀티사이트 출판 워크플로우가 필요할 경우 Wagtail을 별도 어댑터/앱으로 검토한다.
