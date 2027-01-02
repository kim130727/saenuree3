# Changelog

All notable changes to Hanabok Workspace will be documented in this file.

## [Unreleased]

- 구 플러그인 패키지(`frontend/vendor/hanabok-*.tgz`, `@hanabok/*` 의존성)와 호스트 내 읽기 전용 업무 공간(`WorkspaceReadOnlyView`, `Host{Office,Erp,Members}Panel`, `productAdapters`, `src/plugins/*`)을 제거해 `saenuree3`를 순수 공개 홈페이지 및 `hanabok-os` 연결 구조로 경량화했다.

- 하나복 공용 멀티테넌트 웹앱(`hanabok-os`) 전환에 따라 구 플러그인(`.tgz`) 자동 동기화 워크플로(`.github/workflows/hanabok-sync.yml`), `products.json`, `scripts/hanabok*`, `scripts/check_hanabok.ps1`, `tests/hanabok/`, `schemas/` 및 구 업데이트 현황 화면(`AdminUpdateStatusView`)을 제거하고, `.github/workflows/hanabok-integration.yml`과 `.github/workflows/hanabok-deploy.yml`을 `saenuree3` 자체 테스트·빌드·Cloudflare Workers 배포 기준으로 분리·경량화했다.

- 운영 배포 워크플로(`.github/workflows/hanabok-deploy.yml`)를 `main` 푸시 시 통합 검증(`verify`) 통과 후 자동 배포되도록 전환하고, 공개 홈 상단 배너 정리 및 승인 계정용 읽기·조회 업무 공간(`WorkspaceReadOnlyView`)을 연결했다. [ADR-026](docs/DECISIONS.md)

- 7단계 관리자 업데이트 현황 화면(`/#updates`), 원격 배포 준비 점검 CLI(`scripts/hanabok/check_deploy_readiness.py`)·체크리스트(`docs/archive/PRODUCTION_DEPLOY_CHECKLIST.md`), 규칙 준수 Firebase 문서·전자결재 호스트 포트(`frontend/src/host/ports.ts`)와 테스트를 추가했다. [ADR-027](docs/DECISIONS.md)

- 6단계 운영 승인 배포 워크플로(`.github/workflows/hanabok-deploy.yml`), 배포 기록 스키마·CLI(`scripts/hanabok/deploy_record.py`), 격리 롤백 후보 생성 도구(`scripts/hanabok/prepare_rollback.py`)와 단위 테스트를 추가했다. [ADR-026](docs/DECISIONS.md)

- Office·ERP·Members의 DB 의존성 및 산출물 검사와 네 화면의 내보내기 빌드 검사를 추가했다. 세 제품 업데이트와 기존 버전 복구를 임시 호스트에서 시험할 수 있다.

- 공개 홈에 Firebase 이메일 회원가입·로그인·로그아웃과 에뮬레이터 시험을 추가했다. [ADR-024](docs/DECISIONS.md)

- 기존 앱 서버와 SQL 연동을 제거했다. 공개 홈페이지를 유지하고 기존 문서·결재 서비스를 중단했다. [ADR-023](docs/DECISIONS.md)

- 웹 패키지 후보 생성과 PR 검증에 로컬 Firestore 권한 검사를 추가했다. [자동 업데이트 v1.2](docs/archive/HANABOK_AUTO_UPDATE_SPEC.md) · [ADR-022](docs/DECISIONS.md)

- 하나복 자동 업데이트 v1.1의 로컬 릴리스 검증기, JSON 스키마와 가상 패키지 테스트를 추가했다. [ADR-021](docs/DECISIONS.md)

- 새누리3교회 전용 Firestore 기본 DB에 [공통 경로와 권한 규칙](docs/HANABOK_FIRESTORE.md), 조회 색인과 로컬 에뮬레이터 검사를 추가했다. 기존 업무 데이터는 이전하지 않았다.

- saenuree3 본체에 단일 Firebase 웹 앱 초기화와 Office·ERP·Members 패키지 연결을 추가했다. 별도 제품 DB 없이 기존 호스트 API를 사용한다. [ADR-019](docs/DECISIONS.md)


- [하나복 통합 개발 기획안](docs/archive/HANABOK_PLAN.md)에 네 저장소의 개발 범위, 계정·교적 연결 및 지급 대기함 설계를 정리하고, v1 공통 타입과 메모리 예제를 추가했다. `scripts/check_hanabok.ps1`로 버전 조합, URL, 세션·권한, 백엔드 회귀, 프론트엔드 테스트와 빌드를 확인할 수 있다.

- Office, ERP, Design, Community를 포함한 제품명을 Hanabok으로 통일했습니다.

### 2026-12-16
- **Hanabok Members (`members` 앱, CHMS-01/02 MVP)**: 로그인 계정과 분리된 성도 교적(`Member`), 가정/세대(`Household`), 목장/교구(`ChurchGroup`), 부서 소속(`MemberDepartment`), 교적 이력(`MembershipHistory`), CSV/XLSX 스테이징 가져오기 및 중복·오류 검출 API(`/api/v1/members/...`)와 지연 로딩 UI(`MembersWorkspace`)를 추가했다.
- **Hanabok ERP (`erp` 앱, ERP-01~03 MVP)**: 회계연도(`FiscalYear`), 기금(`Fund`), 수입·지출 분리 예산(`BudgetCategory`/`BudgetItem`/`BudgetVersion`/`BudgetLine`), 매크로 비실행 Excel/CSV 스테이징 및 `#REF!` 수식 오류 검토(`BudgetImportBatch`), 지출결의·예산 예약·기존 전자결재 동기화(`ExpenseRequest`/`BudgetReservation` + `approvals.services` idempotent 훅), 부분/전액 지급 확인(`Payment`/`PaymentAllocation`), 수식 주입 방지 CSV 집행 보고서 API(`/api/v1/erp/...`)와 지연 로딩 UI(`ErpWorkspace`)를 추가했다. 운영 반영 전 `members`, `erp` 초기 마이그레이션(`0001_initial`)이 필요하다.
- **보안 및 설정 강화**: 운영 `prod.py`에서 `SECRET_KEY` 및 `ALLOWED_HOSTS`/`RENDER_EXTERNAL_HOSTNAME` 미설정 시 `RuntimeError` 강제, 하드코딩된 EC2 IP/도메인 환경변수 분리, ONLYOFFICE 콜백 `urlparse` SSRF·리다이렉트 차단 및 타임스탬프 만료 검증 추가, 컨테이너 환경에 맞춘 `StreamHandler` 중심 로깅 정리, 미사용 레거시 `frontend/worker/` 파일 정리.

### 2026-12-15
- 전자결재 진입을 업무 공간에 모았다. 기존 결재 주소에서 공통 로그인 또는 가입 후 원래 문서로 돌아가며 결재 메뉴에도 교회 로고와 색상을 적용한다.
- Django 운영 환경에서 WhiteNoise로 회원·결재 화면과 관리자 화면의 정적 파일을 제공한다.
- 새누리3교회 로고와 주보를 홈페이지, 대시보드, 모바일 문서·결재 화면에 반영했다.
- 브라우저 단독 모드와 예시 홈페이지 자동 발행을 제거하고 Django 회원가입·로그인 및 연결 오류 재시도를 추가했다.
- Cloudflare Worker에서 Render Django로 요청을 전달하고 신규 업무 문서 원본을 PostgreSQL에 저장한다. 적용 전 workspace 0005 마이그레이션이 필요하다.


### 2026-12-15
- 회원 전자결재에서 서버 로그인, 회원 검색·프로필·비밀번호 변경, CHAIR 임명·해제, 협의·순차 결재·수신, 첨부파일과 ZIP 다운로드, 회수·수정·재상신, CSV 내보내기를 지원한다. 기존 공개 체험 계정과 회원 문서의 권한을 분리했다.
- Cloudflare 공개 체험의 새 결재 상신 링크를 연결했다. 동시 협의, 순차 결재, 완료 후 수신, 반려 사유와 이력을 지원한다. 공개 체험은 제목과 기안 본문만 공유한다.
- Cloudflare Workers에서 공개 체험 계정으로 Studio 업무를 공유하고 예약할 수 있다. 브라우저별로 참여자를 구분하고 Neon의 테스트 전용 스키마를 사용한다.
- 설정 아래에 Hanabok Dev Studio를 추가했다. 교회 관리자는 업무를 등록하고 성도는 개인 AI 도구 선택, 예약, 명세 내보내기, PR 주소 제출을 할 수 있다. Django의 devstudio 초기 마이그레이션이 필요하다.
- 로그인 성공 후 GET 전용 회원 조회 뷰를 POST로 호출해 405 응답이 발생하던 문제를 수정했다.

### 2026-12-14
- Hanabok Office의 DOCX·XLSX·PPTX 편집기에 한국어 언어팩, 형식별 리본과 명령 검색, 현재 편집본 다운로드를 추가했다. 저장과 내부 탭 전환 중 편집 세션을 유지하며 개발 서버의 WASM 작업 파일 로딩 오류를 수정했다.
- Django?? Neon PostgreSQL? `DATABASE_URL`? TLS ??? ????. ?? ?? PostgreSQL ??? SQLite ???? ???? ?? ?? ???? ?? DB?? ????.

### Added — Phase 0 (2026-12-13)
- 기존 `eapproval` 코드베이스 분석 및 회귀 테스트 검증 (8/8 통과)
- `AGENTS.md`, `README.md`, `CHANGELOG.md` 작성
- `docs/` 핵심 설계 문서 작성:
  - `OPEN_SOURCE_REFERENCES.md` (오픈소스 라이선스/웹 전환성/적용 상태 분석)
  - `ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `ROADMAP.md`, `DECISIONS.md`
  - `PROJECT_VISION.md`, `REQUIREMENTS.md`, `TEMPLATE_SYSTEM.md`, `OFFICE_ADAPTER.md`
  - `STORAGE_ADAPTER.md`, `GOOGLE_DRIVE_INTEGRATION.md`, `EAPPROVAL_INTEGRATION.md`
  - `WORSHIP_STUDIO.md`, `MCP_ARCHITECTURE.md`, `UI_UX_GUIDELINES.md`
  - `SECURITY.md`, `DEPLOYMENT.md`, `TEST_PLAN.md`, `COST_ESTIMATE.md`

### Added — Phase 1 (2026-12-13)
- Django `workspace` 앱 추가 (조직/부서/권한, Storage Adapter, 로컬 테스트 저장소, Google Drive 연결 메타데이터, 오피스 문서 메타데이터, 기존 전자결재 요약 API)
- React + TypeScript + Vite + Tailwind 기반 Hanabok Workspace 반응형 UI 기초 구축

### Added — Phase 2 (2026-12-13)
- 바이너리 문서 업로드(`POST /api/v1/documents/upload/`), 바이너리 조회/저장(`GET/PUT /api/v1/documents/<id>/content/`) 및 ETag 충돌 감지 API 추가
- `@rhwp/editor@0.9.2` (MIT) 동적 로딩 기반 `RhwpOfficeAdapter` 및 `HwpEditorPanel` 구현
- HWP/HWPX 열기·편집·저장·20초 dirty 감지 자동 저장·`exportHwpVerify` 서식 검증·`getPageSvg(profile:'print')` PDF/인쇄·누름틀 필드 감지(`GetFieldList`) UI 통합

### Added — Phase 3 (2026-12-13)
- `DocumentTemplate`, `TemplateVersion`, `DocumentSubmission` 모델(JSONField/PostgreSQL JSONB + 정규화 통계 컬럼 `event_date`, `amount_krw`, `participant_count`) 및 마이그레이션(`0002`) 추가
- 서버 측 JSON Schema 검증기(`template_engine.py`), 기본 공식 템플릿 시드(행사 결과 보고서, 설교 원고), 템플릿 버전 불변성 보장 API 추가
- 프론트엔드 `TemplatesWorkspace` (Template Builder + JSON Schema 동적 입력폼 + 작성 내역 테이블) 및 `HwpEditorPanel` `PutFieldText` 배치 누름틀 자동 입력 연동

### Added — Phase 4 (2026-12-13)
- `approval_bridge.py` & `approval_views.py`: 템플릿 제출물·오피스 문서를 기존 `approvals.services.create_document_with_lines_and_files()`로 상신, 상신 시점 파일 SHA-256 해시·입력값 스냅샷을 `DocumentRevision(is_approval_snapshot=True)`에 불변 고정
- Workspace API 결재 처리(`approve`/`reject`/`withdraw`/`redraft`) 및 기존 `approvals.Document` 상태↔`DocumentSubmission.status` 자동 동기화, 최종 승인 후 덮어쓰기 차단
- 프론트엔드 `ApprovalSubmitModal` 및 결재 대기함 원클릭 승인/반려 UI 통합

### Added — Phase 5, 6, 7 (2026-12-13)
- **Phase 5 (통합 오피스 확장)**: `exceljs` 기반 지연 로딩 `SpreadsheetPanel`(XLSX 열기·편집·저장), `pdf-lib` 기반 지연 로딩 `PdfPreviewPanel`(PDF 열람·쪽수 검사) 구현
- **Phase 6 (Worship Studio)**: `Sermon`, `WorshipService` 모델(`0003` 마이그레이션) 및 REST API, `WorshipStudioWorkspace` UI, `PptxGenJS` 지연 로딩 예배/설교 PPTX 자동 생성 구현 (실시간 송출 제외 원칙 준수)
- **Phase 7 (Hanabok Data)**: 공식 승인(`APPROVED`) 데이터 기준 사역 통계 API(`analytics_views.py`), CSV 내보내기, `ChurchDataWorkspace` 대시보드 및 `ExcelJS`/`PptxGenJS` 연간 사역보고서 자동 생성 구현

### Added — Phase 8 & Phase 9 (2026-12-13)
- **Phase 8 (Hanabok AI & MCP)**: 개인정보/민감정보 자동 마스킹(`pii_masker.py`), 권한 검증 및 고권한 결재 자율 실행 차단 가드레일이 적용된 교회 전용 MCP 도구 API(`/api/v1/mcp/tools/`, `/api/v1/mcp/call/`) 구현
- **Phase 9 (모바일 PWA 및 운영 안정화)**: PWA 매니페스트(`manifest.webmanifest`)·API 비캐시 Service Worker(`sw.js`)·모바일 하단 빠른 내비게이션, 읽기 전용 백업 스크립트(`scripts/backup_eapproval.ps1`), 운영 매뉴얼(`docs/archive/OPERATIONS_MANUAL.md`) 작성

### Added — Phase 5 Expansion (2026-12-13)
- 브라우저 네이티브 지연 로딩 `DocxEditorPanel`(`docx` MIT + `mammoth` BSD-2-Clause) 및 `PptxEditorPanel`(`jszip` MIT + `pptxgenjs` MIT) 구현
- 선택적 `ONLYOFFICE DocumentServer` 어댑터(`onlyoffice_views.py`, `OnlyOfficePanel.tsx`) 추가 — AGPL 소스 비결합, `ONLYOFFICE_SERVER_URL` 설정 시 활성화, HMAC 서명 및 SSRF 출처 검증 적용

### Added — v1.1 Expansion (2026-12-13)
- **Hanabok Bulletin**: `Bulletin` 모델(`0004` 마이그레이션), 발행 워크플로우(`DRAFT`→`PUBLISHED`/`SCHEDULED`), 서버 정제+클라이언트 `DOMPurify` 이중 XSS 방어, 큰 글씨 보기, `qrcode.react` QR코드 공유, 공개 전자주보 아카이브(`/api/v1/public/bulletins/...`)
- **Hanabok Home & Social**: `HomePageSection`, `SocialAccount`, `SocialPostReference` 경량 CMS 및 공식 YouTube(`youtube-nocookie.com`)·Instagram 링크 검증(비공식 스크래핑 금지), 비로그인 공개 홈페이지(`PublicChurchHome`)와 내부 업무 공간 완전 분리
- **Hanabok Meeting (네이버 웨일온)**: `MeetingRoom`, `Meeting`, `WhaleOnProviderAdapter`(공식 HTTPS 도메인 검증 및 미지원 API 정직 표기), 부서 권한 격리 및 `회의록` 템플릿/전자결재 연동
- **Hanabok Community & Notifications**: `행사·교육 신청서` 템플릿 재사용, `Notification`·`NotificationPreference` 통합 알림 및 상단 알림 배지
- **문서 확장**: 7개 신규 v1.1 설계 문서 작성 및 11개 추가 오픈소스 참조(총 34개) `docs/OPEN_SOURCE_REFERENCES.md` 반영

### Changed — BetterOffice WASM Engine + GenOffice UI Hybrid (2026-12-13)
- DOCX/XLSX/PPTX 핵심 편집 엔진을 `@betteroffice/docx-react@0.6.1`, `@betteroffice/xlsx-react@0.6.1`, `@betteroffice/pptx-react@0.6.1` (Apache-2.0, Rust+WASM) 고정 버전 공식 React 에디터로 전환(지연 로딩)
- HWP/HWPX `@rhwp/editor@0.9.2` (MIT) 보존 및 공통 편집 명령 계층 `ChurchOfficeCommandAdapter` (`commandAdapter.ts`) 도입
- **Phase 4 (GenOffice 스타일 UI 통합, AI 사이드바 보류)**: `OfficeRibbon`(홈 / 검토·서식 / 파일·결재 탭, 엔진 미지원 명령 비활성화) + `OfficeStatusBar` + 멀티 탭 문서 편집(`App.tsx`)을 HWPX·DOCX·XLSX·PPTX 4종 에디터에 통합
- **Phase 5 (다중 형식 템플릿 데이터 바인딩)**: `templateBinder.ts`로 HWP 누름틀, DOCX Content Control, XLSX Named Range(Defined Names)/셀 주소, PPTX 플레이스홀더, HTML/MD 슬롯 바인딩 및 `Template Builder` 다중 형식 확장, 기본 DOCX 지출결의서·XLSX 예산표 템플릿 추가
- **Phase 7 (HTML · Markdown 시각적 편집기)**: `DOMPurify` XSS 정제, 분할/미리보기/소스 보기, 데스크톱·모바일(390px) 반응형 전환, 전자주보 HTML 블록 스니펫이 포함된 `HtmlMarkdownEditorPanel`을 지연 로딩으로 통합하고 `BulletinCmsWorkspace`의 `HTML 디자인`과 연결
- `ADR-006` 작성 및 `OPEN_SOURCE_REFERENCES.md`에 BetterOffice, Konva, react-konva, PDF.js 추가
