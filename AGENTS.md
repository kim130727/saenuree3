# AGENTS.md — Church Workspace 개발 에이전트 지침

이 문서는 Church Workspace(교회 통합 사역 플랫폼) 저장소에서 작업하는 모든 AI 에이전트(Codex, Antigravity 등)와 개발자가 반드시 준수해야 하는 원칙과 작업 규칙을 정의한다.

## 1. 프로젝트 개요 및 구조

- **저장소 루트**: 현재 saenuree3 체크아웃
- **공통 데이터**: 호스트 한 곳의 Firebase 앱과 기본 Firestore. 이메일 인증은 호스트가 담당하고 업무 쓰기는 중단된 상태다.
- **신규 프론트엔드 (Phase 1+)**: `frontend/` (React + TypeScript + Vite + Tailwind CSS)
- **설계 문서**: `docs/` (오픈소스 참조: `docs/OPEN_SOURCE_REFERENCES.md`, 아키텍처 결정: `docs/DECISIONS.md`)

## 2. 최우선 보존 원칙 (절대 위반 금지)

1. **업무 기능 중단과 권한 보존**:
   - 공개 홈페이지는 Firebase 회원가입·로그인을 제공한다. 인증만으로 업무 권한을 부여하지 않는다. 업무 저장·전자결재는 아직 중단 상태다. 기존 서버로 프록시하거나 가상 사용자에게 운영 권한을 부여하지 않는다.
   - 대체 기능은 Firebase 인증과 권한 검증을 먼저 설계한다. 기존 사용자·첨부 자료는 보존하고 공개 정적 자산에 포함하지 않는다.
2. **운영 안전성**:
   - 운영 DB 마이그레이션, 기존 데이터 삭제, 유료 서비스 활성화, 운영 서버 배포는 **사용자 명시적 승인 없이** 절대 수행하지 않는다.
   - 기본 개발 작업은 `origin/main`과 동기화한 로컬 `main`에서 수행한다. 별도 브랜치는 사용자가 요청할 때 만든다. 검증에는 로컬 테스트 DB를 사용하며 원격 변경을 강제로 덮어쓰지 않는다.
   - 비밀번호, OAuth Client Secret, API 키, `.env` 파일은 절대 Git에 커밋하지 않는다.
3. **보류 범위 준수**:
   - 실시간 예배 화면 송출, 방송실 원격 제어, 프로젝터/OBS 연동, 라이브 스트리밍, 원격 슬라이드 넘김은 구현하지 않는다(`docs/ROADMAP.md`의 향후 확장 후보로만 유지).

## 3. 아키텍처 및 오픈소스 원칙

- **제품 경계**: 독립 웹 패키지는 호스트 어댑터를 사용한다. 데이터 연결은 호스트가 관리한다.
- **오픈소스 재사용 기준**: 새로운 기능을 개발하기 전 반드시 `docs/OPEN_SOURCE_REFERENCES.md`를 먼저 확인한다.
  - 공식 패키지(`@rhwp/editor`, `@rhwp/core`, `pptxgenjs` 등)를 우선 활용하며, 외부 저장소 전체를 무분별하게 복제하지 않는다.
  - 모든 편집기와 저장소는 독립적인 Adapter(`OfficeAdapter`, `StorageAdapter`)를 통해 연결한다.
  - 편집기(특히 WASM 기반 `rhwp`)는 초기 번들에 포함하지 않고 해당 문서를 열 때 동적 로딩(lazy loading)한다.
  - AGPL/GPL 계열(ONLYOFFICE DocumentServer, OpenLP)은 라이선스 의무를 명확히 검토하며 소스 코드를 직접 복제/결합하지 않는다.
- **3대 핵심 설계 원칙**:
  1. **Template First**: 반복 업무 문서는 공식 템플릿에서 시작한다.
  2. **Data First**: 구조화한 데이터는 Firestore 경로와 문서별 접근 규칙을 함께 설계한다.
  3. **Document Fidelity First**: HWP/HWPX 및 OOXML 원본 서식과 레이아웃을 보존한다.

## 4. 테스트 및 검증 규칙

- 패키지 및 보안 규칙 검사는 [버전 정책](docs/HANABOK_VERSION_POLICY.md)을 따른다. 운영 데이터 대신 로컬 Firestore 에뮬레이터를 사용한다.
- 프론트엔드 변경 후 반드시 타입 체크, 빌드, 단위 테스트를 실행한다:
  ```powershell
  cd frontend
  npm run build
  ```
- 확인되지 않은 API나 테스트하지 않은 기능을 "완료"로 보고하지 않는다.
- 아키텍처 변경 시 `docs/DECISIONS.md`에 ADR을 추가하고 `CHANGELOG.md`를 갱신한다.
