# AGENTS.md — Church Workspace 개발 에이전트 지침

이 문서는 Church Workspace(교회 통합 사역 플랫폼) 저장소에서 작업하는 모든 AI 에이전트(Codex, Antigravity 등)와 개발자가 반드시 준수해야 하는 원칙과 작업 규칙을 정의한다.

## 1. 프로젝트 개요 및 구조

- **저장소 루트**: `c:\projects\saenuree3`
- **통합 백엔드**: `backend/` (Django 5.2+, `uv` 기반 Python 3.10+, 기존 `eapproval`에서 `accounts`, `approvals` 앱 100% 이관 + 신규 `workspace` 앱)
- **신규 프론트엔드 (Phase 1+)**: `frontend/` (React + TypeScript + Vite + Tailwind CSS)
- **설계 문서**: `docs/` (오픈소스 참조: `docs/OPEN_SOURCE_REFERENCES.md`, 아키텍처 결정: `docs/DECISIONS.md`)

## 2. 최우선 보존 원칙 (절대 위반 금지)

1. **기존 `eapproval` 시스템 보존**:
   - `accounts.Profile`, `approvals.Document`, `approvals.DocumentLine`, `approvals.Attachment` 모델의 기존 필드와 의미를 파괴적으로 변경하지 않는다.
   - 기존 URL(`/accounts/...`, `/approvals/...`, `/admin/`)과 권한 규칙(`User.groups`의 `CHAIR` 그룹 기반 `is_chair`, `can_view_document`, `can_act_on_line`)을 유지한다.
   - `Profile.role`은 표시/검색용 캐시일 뿐이므로 단독 권한 판단 기준으로 사용하지 않는다.
2. **운영 안전성**:
   - 운영 DB 마이그레이션, 기존 데이터 삭제, 유료 서비스 활성화, 운영 서버 배포는 **사용자 명시적 승인 없이** 절대 수행하지 않는다.
   - 기본 개발 작업은 `origin/main`과 동기화한 로컬 `main`에서 수행한다. 별도 브랜치는 사용자가 요청할 때 만든다. 검증에는 로컬 테스트 DB를 사용하며 원격 변경을 강제로 덮어쓰지 않는다.
   - 비밀번호, OAuth Client Secret, API 키, `.env` 파일은 절대 Git에 커밋하지 않는다.
3. **보류 범위 준수**:
   - 실시간 예배 화면 송출, 방송실 원격 제어, 프로젝터/OBS 연동, 라이브 스트리밍, 원격 슬라이드 넘김은 구현하지 않는다(`docs/ROADMAP.md`의 향후 확장 후보로만 유지).

## 3. 아키텍처 및 오픈소스 원칙

- **모듈형 모놀리스**: 기존 Django 프로젝트(`eapproval`)에 신규 앱(`workspace` 등)을 추가하는 방식으로 점진 확장한다.
- **오픈소스 재사용 기준**: 새로운 기능을 개발하기 전 반드시 `docs/OPEN_SOURCE_REFERENCES.md`를 먼저 확인한다.
  - 공식 패키지(`@rhwp/editor`, `@rhwp/core`, `pptxgenjs` 등)를 우선 활용하며, 외부 저장소 전체를 무분별하게 복제하지 않는다.
  - 모든 편집기와 저장소는 독립적인 Adapter(`OfficeAdapter`, `StorageAdapter`)를 통해 연결한다.
  - 편집기(특히 WASM 기반 `rhwp`)는 초기 번들에 포함하지 않고 해당 문서를 열 때 동적 로딩(lazy loading)한다.
  - AGPL/GPL 계열(ONLYOFFICE DocumentServer, OpenLP)은 라이선스 의무를 명확히 검토하며 소스 코드를 직접 복제/결합하지 않는다.
- **3대 핵심 설계 원칙**:
  1. **Template First**: 반복 업무 문서는 공식 템플릿에서 시작한다.
  2. **Data First**: 구조화 입력값은 DB(PostgreSQL JSONB / Django JSONField + 정규화 컬럼)에 저장해 검색·통계에 재사용한다.
  3. **Document Fidelity First**: HWP/HWPX 및 OOXML 원본 서식과 레이아웃을 보존한다.

## 4. 테스트 및 검증 규칙

- 백엔드 변경 후 반드시 기존 회귀 테스트 + 신규 테스트를 실행한다:
  ```powershell
  cd backend
  .\.venv\Scripts\python.exe manage.py test accounts approvals workspace -v 2
  ```
- 프론트엔드 변경 후 반드시 타입 체크, 빌드, 단위 테스트를 실행한다:
  ```powershell
  cd frontend
  npm run build
  ```
- 확인되지 않은 API나 테스트하지 않은 기능을 "완료"로 보고하지 않는다.
- 아키텍처 변경 시 `docs/DECISIONS.md`에 ADR을 추가하고 `CHANGELOG.md`를 갱신한다.
