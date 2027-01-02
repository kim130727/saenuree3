# Hanabok Bulletin — 한글 기반 HTML 전자주보 (`ELECTRONIC_BULLETIN.md`)

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

## 1. 목적 및 재활용 구조
목회자·사역자가 한 번 작성한 주보를 다음 6가지 형식으로 재활용한다:
- HWP/HWPX 인쇄용 원본 · PDF 인쇄/다운로드 · 모바일 HTML 전자주보 · PostgreSQL 구조화 데이터 · 교회 홈페이지 게시 · PWA 콘텐츠

## 2. 변환 방식
- **Structured Bulletin Mode (기본)**: `Bulletin` 구조화 데이터(예배 순서, 설교, 찬양, 교회 소식, 영상 URL)로 모바일 최적화 HTML을 생성하고 한글 주보 템플릿(`weekly-bulletin`) 누름틀에도 동일 데이터를 바인딩한다.
- **Legacy Conversion Mode**: 기존 한글 주보(`OfficeDocument`)를 연결해 `@rhwp/editor`의 `getPageSvg(page, { profile: 'print' })` 미리보기 및 PDF/원본 다운로드를 함께 제공한다. (`@rhwp/editor@0.9.2`는 `getPageSvg`/`exportHwp`/`exportHwpx`/`exportHml`을 공식 지원하며, HTML 변환 시 서버/클라이언트 XSS 정제(`DOMPurify`)를 필수 적용한다.)

## 3. 발행 워크플로우 및 보안
- 상태 머신: `DRAFT` → `REVIEW` → `APPROVED` → `SCHEDULED` → `PUBLISHED` → `ARCHIVED`
- 초안(`DRAFT`) 저장만으로 외부에 공개되지 않으며, 반드시 명시적 발행(`PUBLISHED` + `is_public=True`)을 거쳐야 `/bulletin/latest`, `/bulletin/YYYY-MM-DD`, `/bulletin/archive`에서 비로그인 열람이 가능하다.
- 공개 주보에는 개인정보(연락처·상담 내용 등)를 포함하지 않으며, 모든 HTML은 서버 정제 + 클라이언트 `DOMPurify` 이중 방어를 적용한다.
