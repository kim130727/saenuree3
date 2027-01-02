# 아키텍처 결정 기록 (`DECISIONS.md` — ADR)

## ADR-001: 기존 `eapproval` Django 프로젝트를 확장하는 모듈형 모놀리스 채택
- **날짜**: 2026-12-13
- **상태**: 채택됨 (Accepted)
- **맥락**: 기존 새누리3교회 전자결재(`eapproval`)는 Django 5.2, `accounts.Profile`, `approvals.Document`/`DocumentLine`/`Attachment`로 운영 중이며 기존 데이터·권한·URL을 보존해야 한다.
- **결정**: 별도 백엔드를 새로 만들지 않고 `eapproval/` 내부에 `workspace` Django 앱을 추가하는 모듈형 모놀리스로 구축한다. 프론트엔드는 `frontend/`(React + TypeScript + Vite)로 분리하고 Django 세션/CSRF 기반 `/api/v1/...` JSON API로 통신한다.
- **근거**: 인증/세션 중복 제거, 운영 비용 0원 증가, 기존 결재 도메인 로직(`approvals/services.py`) 직접 재사용.

## ADR-002: `approvals.Document`와 `workspace.OfficeDocument` 모델 분리
- **날짜**: 2026-12-13
- **상태**: 채택됨 (Accepted)
- **맥락**: 오피스 문서는 임시 작성·버전 관리·드라이브 동기화가 필요하고, 전자결재 문서는 상신·협의·순차결재·반려·완료 상태 머신을 가진다.
- **결정**: 두 모델을 무리하게 통합하지 않고, `OfficeDocument.approval_document` 외래키와 `DocumentRevision(is_approval_snapshot=True)` 스냅샷으로 느슨하게 결합한다.
- **근거**: 기존 `approvals` 테이블 무변경 보장, 결재 진행 중 원본 문서가 수정되어도 승인 대상 스냅샷 불변성 유지.

## ADR-003: 한글 편집기 1순위 엔진으로 `@rhwp/editor` (MIT, WASM) 채택
- **날짜**: 2026-12-13
- **상태**: 채택됨 (Accepted)
- **맥락**: 한국 교회 공식 양식은 대부분 HWP/HWPX이며, 서버 비용 없이 웹에서 누름틀 필드(`GetFieldList`, `PutFieldText`)를 지원해야 한다.
- **결정**: npm 공식 패키지 `@rhwp/editor`(0.9.2, MIT) 및 `@rhwp/core`(0.9.2, MIT)를 `OfficeAdapter` 뒤에서 동적 로딩(lazy loading)한다.
- **근거**: MIT 라이선스, 브라우저 WASM 실행으로 서버 비용 0원, 한컴 호환 필드 API 지원 확인.

## ADR-004: 저장소 추상화(`StorageAdapter`) 및 최소 OAuth 권한(`drive.file`) 원칙
- **날짜**: 2026-12-13
- **상태**: 채택됨 (Accepted)
- **맥락**: 운영에서는 Google Drive를 기본 저장소로 쓰되, 개발/테스트 및 향후 OneDrive/Nextcloud/S3 확장이 가능해야 한다.
- **결정**: `workspace/storage/base.py`에 공통 `StorageAdapter` 인터페이스(`list`, `get`, `create`, `update`, `move`, `download`, `delete`, `get_metadata`, `get_version`)를 정의하고, Phase 1에서는 `LocalStorageAdapter`(개발/테스트)와 `GoogleDriveAdapter`(OAuth 연결 메타데이터 및 API 클라이언트 골격)를 구현한다.
- **근거**: Google Drive 종속성 방지, 로컬 환경에서 외부 결제/계정 없이 완전한 E2E 테스트 가능.

## ADR-005: ONLYOFFICE(AGPL) 및 OpenLP(GPL) 라이선스 격리
- **날짜**: 2026-12-13
- **상태**: 채택됨 (Accepted)
- **결정**: ONLYOFFICE DocumentServer(AGPL v3)는 초기 미설치·어댑터 대안으로만 유지하고, OpenLP(GPL v3+)는 소스 코드를 일절 복제하지 않고 예배 자료 개념 참고에만 사용한다.

## ADR-006: Hanabok Office — BetterOffice Rust/WASM Engine + GenOffice UI Hybrid 전략 채택
- **날짜**: 2026-12-13
- **상태**: 채택됨 (Accepted)
- **맥락**: GenOffice 전체(Electron + Rust 사이드카)를 웹으로 포팅하는 비용과 유지보수 부담이 크며, DOCX/XLSX/PPTX의 브라우저 내 무손실 편집 품질을 확보해야 한다.
- **결정**:
  1. **핵심 편집 엔진**: HWP/HWPX는 `@rhwp/editor`(MIT, WASM) 유지, DOCX/XLSX/PPTX는 `@betteroffice/docx-react`, `@betteroffice/xlsx-react`, `@betteroffice/pptx-react` (`0.6.1`, Apache-2.0, Rust+WASM) 공식 고정 버전 패키지를 지연 로딩으로 임베딩한다.
  2. **UI 및 고급 기능**: `ChurchOfficeCommandAdapter`(`execute`, `canExecute`, `getCommandState`, `getSelection`, `getCapabilities`, `subscribe`, `undo`, `redo`) 계층으로 엔진과 UI를 분리하고, GenOffice(Apache-2.0 영역, `ee/` 제외)의 리본 UI·고급 편집 UX·AI 에이전트 패턴을 선별 재사용한다.
  3. **라이선스 및 Upstream 원칙**: 원본 엔진 직접 수정을 최소화하고, 지원하지 않는 명령은 UI에서 비활성화/미지원 표시한다.

## ADR-007: Django PostgreSQL ?? URL ??

- ?? 2026-12-14
- Render??? ???? `DATABASE_URL`? ????. ???? ??? `backend/.env`?? ????, URL? `DB_ENGINE`? ?? ?? ?? ?? `.env`? URL? ???.
- psycopg? ?? ???? ??? TLS ??? ????. ???? ???? ??? ??? ? ?? URL ????? ?? ? ??? ??.
- ?? DB? ???? ?? ??? ?? ? ?? ??? `DB_ENGINE=sqlite3`?? ????. `manage.py test`? SQLite ??? DB? ????. ??? ??? ?? ?? ? ?? ??? ????.

## ADR-008 — Hanabok Office의 문서별 편집 세션과 명령 상태 (2026-12-14)

- BetterOffice 0.6.1의 공식 React 편집기와 동적 로딩을 유지한다. Vite 개발 서버에서는 상대 경로로 연결된 Worker 파일을 찾을 수 있도록 세 엔진과 React 패키지를 사전 번들링에서 제외한다.
- 형식별 리본 명령은 SDK의 CommandArgs 타입으로 검사한다. 공통 어댑터는 getState로 명령 가능 여부를 확인하고 subscribe로 상태를 갱신한다. 읽기 전용은 편집기와 리본, 저장 함수에서 각각 제한한다.
- 내부 탭의 OOXML 편집기는 탭을 닫을 때까지 유지한다. 탭 수에 따라 메모리 사용량이 늘어난다. 직접 저장한 버전의 응답은 편집기를 다시 열지 않고 반영한다. 외부 버전 변경은 기존처럼 다시 읽는다.
- 현재 편집본 다운로드는 편집기에서 직렬화한 사본을 제공한다. 원본 다운로드는 기존 저장소에서 읽는다. 저장은 기존 ETag 검사와 권한 체계를 사용한다.

## ADR-009 — Hanabok Dev Studio의 직접 실행 방식 (2026-12-15)

- 기존 Django 세션과 workspace의 is_workspace_admin을 사용한다. 공동 예약의 기준은 Django DB이며 프론트엔드 단독 모드에서는 예약을 제공하지 않는다.
- DevTask는 공개 업무를 관리하고 DevRun은 예약 당시 명세, 기준 커밋, 참여자, 도구, 만료 시각과 PR 주소를 기록한다. 별도 Runner가 없는 단계이므로 예약과 실행 기록을 한 행으로 관리한다. 트랜잭션 및 조건부 유일 제약으로 중복을 차단한다. 제출 후 해당 업무는 재예약할 수 없고 참여자는 다른 업무를 예약할 수 있다.
- 서버는 AI 인증과 실행을 맡지 않는다. PR 주소 형식만 검사하고 CI 및 리뷰 상태는 GitHub에서 직접 확인한다. 계정별 실증이 끝날 때까지 자동 실행은 비활성 상태로 둔다.

## ADR-010 — Runner 및 GitHub 자동화 도입 보류 (제안, 2026-12-15)

- P2에서는 격리 환경과 서명된 명세를 검증하고 허용 범위, 민감정보, 테스트 실패 시 제출을 차단한다. 취소와 만료 시 실행 종료도 검증한다.
- P3에서는 도구별 공식 인증과 비용 검증 후 개별 기능 플래그 적용 여부를 결정한다. P4에서는 서명과 중복 검사를 거친 GitHub 이벤트로 PR의 head SHA와 CI를 연결하고 최신 SHA에 대한 관리자 승인만 인정한다. 운영 배포는 별도 승인으로 유지한다.
- P5의 의존성 그래프와 기여 통계는 파일럿 결과를 확인한 뒤 확정한다.

## ADR-011 — Cloudflare Workers 공개 체험 (2026-12-15)

- 기존 공개 체험 로그인으로 Studio를 시험할 수 있도록 Cloudflare 주소에서만 ADR-009의 Django 세션 방식과 별개로 공개 API를 사용한다. Workers 유료 서비스는 활성화하지 않는다. Neon 공식 서버리스 드라이버를 사용한다.
- 체험 계정은 실명이나 교회 관리자 권한을 증명하지 않는다. 누구나 가상 업무를 등록할 수 있으며 API는 브라우저에서 생성한 식별자의 해시로 소유권을 구분한다. 조건부 UPDATE와 유일 인덱스로 중복 예약을 방지한다. 다른 사람의 공개 입력은 신뢰하지 않는다.
- 별도 스키마와 제한된 DB 역할을 사용한다. 이 역할에는 Django 테이블 권한을 주지 않는다. 테스트 데이터는 실서비스로 자동 이전하지 않는다. 실제 교회 업무로 전환하려면 인증과 권한을 갖춘 API가 필요하다.

## ADR-012 — 공개 체험 전자결재 (2026-12-15)

- 기존 Django 결재 URL, 모델 및 권한은 유지한다. Cloudflare 체험 주소의 `/api/approval-pilot/*` 요청만 Worker에서 처리한다. 기존 체험용 DB 역할로 `studio_pilot.reviewers`와 `studio_pilot.approvals`를 사용한다. 신규 환경은 `frontend/worker/schema.sql` 다음에 `frontend/worker/approvals.sql`을 한 번 적용한다.
- 같은 공개 계정을 여러 사람이 사용할 수 있어 브라우저와 로컬 계정별 식별자의 해시로 참여 번호를 찾는다. 실명 확인 기능이 없고 자기 결재도 허용하는 가상 데이터 전용 환경이다. 사이트 데이터가 사라지면 번호를 복구할 수 없다.
- 기안자, 협의자, 결재자가 문서를 열람한다. 수신자는 완료 후 열람한다. 협의를 병렬로 진행하고 결재는 선택 순서대로 진행한다. 반려 사유는 필수이며 반려 후 추가 처리를 막는다. 요청 ID로 중복 상신을 차단하고 이력 길이를 확인하며 동시 결정을 기록한다.
- 원본 파일과 템플릿 입력값을 자동 전송하지 않는다. 사용자가 확인한 제목과 본문, 결재선, 처리 이력만 보관한다. 실제 교회 업무에는 인증된 Django 환경을 사용한다.

## ADR-013 — 원본 Django 테이블을 사용하는 회원 전자결재 (2026-12-15)

- Cloudflare의 `/accounts/`와 `/approvals/`는 React 회원 화면으로 제공한다. Worker의 `/api/eapproval/`가 PostgreSQL 함수로 Django의 User, Group, Profile, Document, DocumentLine, Attachment를 사용한다. Django 원본 URL, 뷰, 모델과 권한 함수는 그대로 유지한다. 기존 공개 체험은 별도의 역할과 테이블을 사용한다.
- 회원용 DB 역할은 테이블에 직접 접근하지 않는다. 고정된 search_path를 사용하는 `ea.run`만 실행한다. 매 요청에 서버 세션과 활성 계정을 확인한다. 결재선 선택과 위원장 권한은 CHAIR 그룹으로 판정하며 표시용 role 값은 권한의 근거로 쓰지 않는다. 직원은 회원 검색에서, 위원장과 최고관리자는 위원장 관리에서 위원장 자격을 변경한다.
- 회원 DB에서는 Django의 BCryptSHA256PasswordHasher와 PostgreSQL pgcrypto를 사용한다. Worker와 Django의 로그인 세션은 공유하지 않는다. 회원 DB가 비어 있던 상태에서 시작했고 기존 로컬 체험 비밀번호나 과거 EC2 계정은 이전하지 않았다.
- 5MB 이하 개별 첨부를 PostgreSQL에 384KiB 단위로 저장한다. 파일 메타데이터와 문서 변경은 하나의 트랜잭션으로 처리한다. PostgreSQL 환경의 Django 저장소 어댑터는 같은 첨부를 읽고 기존 파일은 파일시스템으로 전달한다. ZIP과 CSV는 접근 권한이 확인된 데이터로 브라우저에서 만든다.
- SQLite 회귀 테스트와 별개로 로컬 PostgreSQL에서 `scripts/test_eapproval_gateway.py`를 실행한다. Django와 Worker의 호환성, 중복 상신, 순서 및 권한, 회수와 재상신을 검증하고 트랜잭션을 되돌린다. 두 구현의 변경 시 양쪽 검증을 함께 수행한다.

## ADR-014 — Django 세션과 PostgreSQL 문서 저장 통합 (2026-12-15)

ADR-013의 로그인 및 요청 처리 방식을 대체한다. Workers는 정적 화면과 Django 요청 전달을 담당한다. 회원가입은 기존 SignupForm, 로그인은 Django 인증과 세션, 결재 권한은 기존 Django 권한 함수에 맡긴다. 브라우저의 체험 계정과 문서는 서버로 복사하지 않으며 통신 실패 시 재시도 화면을 제공한다.

PostgreSQL에서 생성한 새 업무 문서는 DatabaseStorageAdapter가 workspace_workspacefile에 바이너리 원본을 저장한다. 메타데이터와 원본은 같은 트랜잭션에 포함한다. 기존 문서는 storage_provider에 따라 읽고 SQLite 개발 환경에서는 파일시스템을 쓴다. 기존 결재 첨부와 업무 문서는 각각 기존 저장소를 유지한다. DB 용량 및 백업에는 새 문서 원본 크기도 반영해야 한다.

## ADR-015 — Render의 Django 정적 파일 제공 (2026-12-15)

운영 Django가 WhiteNoise와 정적 파일 탐색기를 사용해 회원·결재 화면의 CSS와 JavaScript, 관리자 정적 파일을 제공한다. Worker는 /static/ 요청을 Django로 전달한다. 사용자 첨부파일과 미디어는 정적 파일 탐색 대상에서 제외한다.

## ADR-016 — 업무 공간 인증 화면 통합 (2026-12-15)

Worker와 Vite는 회원 로그인과 가입 주소의 GET 요청에 업무 공간 앱을 제공한다. 기존 Django POST와 결재 권한 확인은 유지한다. 인증 후 같은 사이트의 결재 및 회원 관련 경로만 복귀 대상으로 허용한다. Django 원본 서버에서 직접 접근할 경우 기존 양식을 유지하고 비로그인 상태에서는 결재 메뉴를 숨긴다.

## ADR-017 — 교적관리(`members`)·재정 ERP(`erp`) 모듈형 모놀리스 확장 및 전자결재 연동 (2026-12-16)

- 별도 ERP 서버(Frappe/ERPNext 등)를 초기 도입하지 않고 기존 Django 프로젝트에 `members`와 `erp` 앱을 추가해 `workspace.Church`, `workspace.Department`, `workspace.DepartmentMembership`, `workspace.AuditLog`를 그대로 재사용한다.
- 교적 `members.Member`는 로그인 계정(`User`)과 분리하며 선택적으로만 1:1 연결한다. 부서 소속(`MemberDepartment`)은 로그인 업무 권한(`DepartmentMembership`)과 구분하고, 가족관계만으로 타인의 교적·상담·헌금 열람 권한을 부여하지 않는다.
- 재정 `erp`는 예산 편성(`BudgetVersion`/`BudgetLine`)과 실제 지급(`Payment`/`PaymentAllocation`)을 분리한다. 확정된 예산 버전은 불변으로 보호하며, Excel/CSV 업로드는 매크로·수식을 실행하지 않는 스테이징 단계(`BudgetImportBatch`/`BudgetImportRow`)를 거쳐 수식 오류(`#REF!` 등)와 빈값/0원 구분을 보존한다.
- 지출결의(`ExpenseRequest`) 상신 시 단일 트랜잭션에서 `BudgetLine` 행 잠금(`select_for_update`)으로 가용 예산을 검증하고 `BudgetReservation`을 생성한 뒤 기존 `approvals.services.create_document_with_lines_and_files()`를 호출한다. `approvals/services.py`의 승인·반려·회수·재기안 지점에 idempotent 동기화 훅을 두어 기존 `/approvals/` URL 경유 처리도 예약 해제 및 상태 동기화가 누락되지 않게 한다.
- 결재 완료(`APPROVED`)는 지급 대기 상태이며, 재정부/관리자의 실제 지급 확인(`confirm_expense_payment`) 시에만 예약액을 집행 확정액으로 전환해 중복 차감을 방지한다. 프론트엔드의 `MembersWorkspace`와 `ErpWorkspace`는 `React.lazy`로 지연 로딩한다.

## ADR-018 — 하나복 세 제품의 독립 개발과 호스트 검증 (2026-12-24)

- **배경** 개발 주기는 제품마다 다르며 기존 전자결재와 교적·헌금 자료가 DB 참조로 연결돼 있다.
- **결정** `saenuree3`는 통합 호스트로 유지한다. Office, 전자결재 & ERP, 교적의 웹 UI와 Office 데스크톱 개발은 독립 저장소에서 진행한다. Django 앱과 DB 이력은 호스트에 남긴다. 초기에는 제품 목록 (과거 경로 `../products.json`)에 포함 소스의 기준 버전과 ERP가 참조하는 교적 버전을 기록한다.
- **호환성** 기존 Django 앱 라벨·URL·마이그레이션을 유지하고 [v1 연동 규격](archive/HANABOK_API_CONTRACTS.md)과 제품별 검사를 통과한 조합만 전환한다. 교회별로 서버와 DB를 분리한다.
- **영향** 독립 패키지가 준비될 때까지 로컬 앱을 유지한다. 교적과 ERP의 기존 FK를 유지한다. 세 제품은 [공통 인터페이스](../contracts/v1/ports.ts)와 가상 어댑터로 독립 개발하고 호스트가 실제 API를 연결한다. Cloudflare 데모는 정적 자산과 가상 데이터만 사용한다. [전체 기획안](archive/HANABOK_PLAN.md)에 운영 경계와 제품별 검증 기준을 기록한다.

## ADR-019 — saenuree3 웹 앱과 하나복 기능 패키지 (2026-12-28)

- Firebase 프로젝트와 웹 앱은 모두 `saenuree3`다. 호스트의 [초기화 코드](../frontend/src/host/firebase.ts)에서 웹 앱을 한 번만 생성한다. 설정이 없는 환경에서는 기존 Django 세션을 그대로 사용한다. 웹 앱 등록으로 인증이나 DB가 이전되지는 않는다.
- 세 제품은 호스트가 제공하는 요청 함수와 어댑터를 사용한다. 로그인, CSRF, 결재 권한, 교적과 재정 저장은 호스트에서 관리한다. 제품 데모의 Firebase 설정과 역할 전환은 본체에 넣지 않는다. 현재 서버에 없는 조직도 편집과 풍성한 삶 교육 이력 API는 제공하지 않는다.
- 제품 목록 (과거 경로 `../products.json`)과 frontend/vendor의 로컬 압축 패키지, npm 잠금 파일을 함께 갱신하고 회귀 검사를 통과한 조합만 사용한다. 메뉴 전환 시 해당 제품을 동적으로 로드한다. 기존 문서별 편집 화면과 Django URL을 유지한다.
- [Firebase 검토안](archive/HANABOK_FIREBASE_REVIEW.md)의 로그인 및 데이터 이전은 보류한다. 운영 DB, 배포, 유료 서비스는 변경하지 않는다.

## ADR-020 — 새누리3교회 전용 Firestore와 접근 범위 (2026-12-28)

- 본체 웹 앱이 서울 리전 기본 Firestore 하나에 연결한다. 공통 경로는 [데이터 계약](HANABOK_FIRESTORE.md)에 명시하며 각 제품의 기존 DB는 연결하거나 가져오지 않는다.
- Firestore는 기본 거부 방식이다. 활성 계정만 허용한 요약 자료를 읽고 본인 환경설정을 수정할 수 있다. 권한 부여와 결재·지급은 클라이언트 쓰기를 차단한다.
- 이번 적용 대상은 기본 DB, 교회 설정 한 건, 보안 규칙과 색인이다. 기존 Django 로그인·PostgreSQL 업무 데이터와 홈페이지 배포는 그대로 유지한다.

## ADR-021 — 하나복 제품 릴리스의 로컬 검증 (2026-12-29)

- [자동 업데이트 v1.1](archive/HANABOK_AUTO_UPDATE_SPEC.md)에 따라 호스트 계약 원본의 해시와 제품별 호환성 시험을 분리한다. 제품 내부 타입 파일은 경로와 주석이 다를 수 있다.
- 기존 products.json과 vendor 패키지를 유지한다. 자동화 전용 jsonschema로 필드 형식을 검사하고 Python으로 독립적인 태그 정보와 파일 내용을 대조한다.
- 1단계 도구는 로컬 파일만 읽는다. 실제 게시 출처 확인, 설치, PR과 배포 승인은 후속 단계에서 분리한다.

## ADR-022 — 웹 업데이트의 Firebase 검증 범위 (2026-12-29)

- 제품 패키지 업데이트는 호스트의 Firebase 단일 초기화, 제품 어댑터 경계, 설치 조합, Firestore 규칙과 웹 빌드를 검증한다. 가상 계정과 demo-saenuree3 로컬 에뮬레이터만 사용한다.
- 기존 Django 및 SQL 검사는 별도 백엔드 개발용으로 보존한다. 기존 로그인과 문서 API 호출이 남아 있으므로 웹 패키지 검사 통과가 전체 앱의 데이터 이관 완료를 뜻하지 않는다.
- 후보 작성과 검증에는 저장소 읽기 권한만 부여한다. 검증된 후보의 단일 PR 생성에만 별도 GitHub App을 사용한다. 운영 배포와 규칙 배포는 포함하지 않는다.

## ADR-023 — 기존 서버 제거와 공개 홈 유지 (2026-12-29)

- ADR-022의 기존 백엔드 보존 결정을 변경한다. Django 코드와 SQL 연결, 개발 프록시, 소셜 수집 예약 작업을 제거한다. 운영 서비스와 데이터는 변경하지 않는다.
- 공개 홈은 정적 안내와 연락처를 제공한다. 인증과 업무 저장·결재는 대체 구현 전까지 중단한다. 이전 업무 화면은 타입 검사 대상으로만 유지한다.
- 이전 API 경로 목록은 제품 계약 해시 호환을 위해 보존한다. 이 목록은 활성 서버나 권한을 의미하지 않는다.

## ADR-024 — 공개 홈페이지의 Firebase 이메일 인증 (2026-12-29)

- ADR-023에서 보류한 회원가입과 로그인만 Firebase Authentication으로 제공한다. 공용 기기를 고려해 브라우저 탭 단위 세션을 사용한다.
- 회원가입은 인증 계정만 만든다. 교회 업무 권한과 교적 연결은 별도 절차이며 기존 서버나 ERP 독립 프로젝트로 토큰을 전달하지 않는다.
- 로컬 브라우저 시험은 demo-saenuree3 Auth 에뮬레이터에서만 진행한다.

## ADR-025 — 통합 제품의 데이터 소유권 (2026-12-29)

- 사용자와 조직, 문서, 결재, 명부의 인증·권한·저장 책임은 saenuree3의 Firebase에 둔다. 제품은 기능과 타입, 스타일을 제공하고 호스트의 포트로 작업을 요청한다. 포트가 준비되지 않은 작업은 중단 상태를 유지한다.
- 자동 업데이트 시 런타임 의존성 허용 목록, 배포 파일 형식 및 JS의 직접 저장 흔적을 검사한다. 기존 Office 0.1.0의 고정 해시와 일치하는 재검사만 로컬 저장 흔적을 허용한다. 문자열 검사는 코드 리뷰나 Firestore 권한 규칙을 대체하지 않는다.
- 제품 패키지 변경과 복구는 Firebase 설정, 규칙, 데이터 변경을 포함하지 않는다.

## ADR-026 — 운영 배포 자동화(검증 선행) 및 배포·복구 기록 규격 (2026-12-29)

- 운영 배포 워크플로(`.github/workflows/hanabok-deploy.yml`)는 `main` 푸시(`push: branches: [main]`) 및 수동 실행(`workflow_dispatch`)으로 실행하며, 반드시 통합 검증(`verify`)을 통과한 뒤에만 `environment: production`으로 배포한다. `pull_request`에서는 절대 배포하지 않는다.
- 배포 대상은 Cloudflare Workers 정적 자산(`wrangler.jsonc`)으로 한정하며, 웹 패키지 배포 및 롤백 경로에서 `firebase deploy`나 Firestore 규칙·데이터 변경을 실행하지 않는다.
- 모든 배포 시도와 결과(`PENDING`, `DEPLOYED`, `DEPLOY_FAILED`, `ROLLED_BACK`)는 `schemas/deployment-record.schema.json` 규격으로 기록해 아티팩트로 보존하고, 실패 시 `scripts/hanabok/prepare_rollback.py`로 직전 검증 커밋의 웹 패키지 조합만 격리 추출해 재검증 후 복구한다.

## ADR-027 — 읽기 전용 업데이트 현황 화면과 규칙 준수 Firebase 호스트 포트 (2026-12-29)

- 7단계 관리자 업데이트 현황(`/#updates`)은 브라우저로 GitHub 토큰을 전달하지 않으며, 번들된 `products.json`(main 병합 기준)과 운영자가 선택한 `deploy-record.json` 아티팩트(운영 배포 기준)를 분리해 대조한다. 성도·재정·결재 데이터는 이 화면과 격리한다.
- Firebase 기반 문서·지출 조회 및 환경설정 저장은 `frontend/src/host/ports.ts`에 집중하고 `firestore.rules`의 쿼리 제약(`deleted == false`, `visibility`, `departmentId`, `requesterUid`)을 코드 수준에서 강제한다. 문서 쓰기·결재 상신·승인·지급 확정은 신뢰된 서버(`TrustedWorkspaceService`)가 연결되기 전까지 기본 차단(`HostPortDisabledError`)을 유지한다.
