# 요구사항 정의서 (`REQUIREMENTS.md`)

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

## 1. 사용자 역할 (RBAC)
- 시스템 관리자 (`SYSTEM_ADMIN` / Django `is_superuser`)
- 교회 관리자 (`CHURCH_ADMIN`)
- 목회자 (`PASTOR`)
- 사역자 (`MINISTER`)
- 위원장 (`CHAIR` — 기존 `User.groups`의 `CHAIR` 그룹과 호환)
- 결재 담당자 (`APPROVER`)
- 재정 담당자 (`FINANCE`)
- 일반 성도 (`MEMBER`)
- 열람 전용 (`VIEWER`)

## 2. 기능 요구사항 요약
- **인증·조직**: 기존 Django 로그인/프로필/교육 이력 보존 + 교회·부서·소속 관리
- **Hanabok Drive**: Google Drive 연결/해제, 기본 폴더 설정, Storage Adapter 기반 파일 CRUD, 최근 문서, 즐겨찾기
- **Hanabok Office**: HWP/HWPX(`rhwp`), DOCX/XLSX/PPTX/PDF/MD/TXT 웹 편집, lazy loading, 자동 저장, 충돌 감지
- **Hanabok Forms**: 템플릿 등록·버전 관리, JSON Schema 동적 입력폼, 누름틀/필드 바인딩, Form/Office/Hybrid 모드
- **Hanabok Approval**: 기존 `eapproval` 100% 호환 + 오피스 문서 결재 상신 및 승인 스냅샷 불변성 보장
- **Worship Studio**: 설교·예배 순서·찬양·주보·PPTX 생성 (실시간 화면 송출 제외)
- **Hanabok Data**: 승인 데이터 기반 검색·집계·예산/지출 분석·연간 사역보고서 자동 생성
- **Hanabok AI & MCP**: 선택적 AI 작성 지원(외부 전송 시 민감정보 제외), 교회 전용 MCP 도구

## 3. 비기능 요구사항
- **보안**: 모든 API 서버 측 권한 검사, CSRF/XSS 방어, OAuth state/PKCE, 토큰 암호화, 감사 로그
- **반응형/접근성**: 데스크톱(편집), 태블릿(검토), 모바일(입력폼·결재·열람), 고령 성도용 가독성 확보
- **성능**: 편집기 코드 분할, 자동 저장 debounce, DB↔Drive 비원자적 저장 복구
