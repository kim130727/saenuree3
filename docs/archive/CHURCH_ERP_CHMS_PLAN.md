# Hanabok Workspace — 교적관리·ERP·전자결재 통합 구축 기획서

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

- 대상: [kim130727/saenuree3](https://github.com/kim130727/saenuree3)
- 작성일: 2026-12-16 | 버전: v1.0 (검토안)
- 권장 저장 위치: `docs/archive/CHURCH_ERP_CHMS_PLAN.md`
- 범위: Hanabok Members, Hanabok ERP, Hanabok Approval 연동 및 2027년 예산 이관
- 상태: 개발 제안. 운영 반영 및 예산 확정은 별도 승인 필요.

> 이 문서는 내부 검토용이다. 공개 저장소에 커밋할 때는 실제 예산 금액, 사례비, 거래처, 개인 식별정보를 제거한 개발 명세만 사용한다. 원본 엑셀은 운영 관리자에게만 제공한다.

## 1. 목적 및 핵심 결정

기존 Hanabok Workspace에 교적과 재정 운영 기능을 추가하여 성도·조직·예산·전자결재·지급·회계·보고를 연결한다. 별도 ERP 서버의 초기 도입은 보류하고 기존 Django 모듈형 모놀리스를 확장한다. 회계 기능의 정확성은 기존 오직 ERP와 병행 검증하며, 필요 시 ERPNext API 연동을 재평가한다.

- 기존 전자결재 및 오피스 기능을 파괴적으로 변경하지 않는다.
- Template First, Data First, Document Fidelity First 원칙을 유지한다.
- 회계 원장과 예산 집행의 기준 데이터를 명확히 구분한다.
- 조직·인증·권한·문서·감사로그는 기존 기능을 재사용한다.
- 실제 운영 개인정보 및 재정자료는 공개 GitHub와 AI 개발 환경에서 제외한다.
- 자체 상시 PC, 별도 화상회의 인프라 및 실시간 예배 송출은 범위에서 제외한다.

## 2. 현행 저장소와 통합 전략

2026-12-16 조회한 main의 README, AGENTS, DATABASE_SCHEMA, EAPPROVAL_INTEGRATION 및 approvals/models.py를 기준으로 한다. 전체 구현 및 테스트 실행 여부는 별도 조사한다.

| 영역 | 확인된 구조/설계 | 통합 방안 |
|---|---|---|
| 백엔드 | Django 5.2+, accounts, approvals, workspace, devstudio | members, erp 앱 신규 추가 |
| 프런트엔드 | React, TypeScript, Vite, Tailwind | 기존 메뉴/레이아웃 재사용, 모듈별 lazy loading |
| 조직 | workspace Church, Department, DepartmentMembership 설계 | 실제 모델 확인 후 재사용, 중복 모델 금지 |
| 결재 | Document, DocumentLine, Attachment | 신규 ERP 신청 모델에서 참조 |
| 문서 | OfficeDocument, DocumentRevision, TemplateVersion, DocumentSubmission 설계 | 양식/스냅샷/증빙 연동 |
| 저장 | StorageAdapter, Google Drive 설계 | 기존 비공개 저장소 연동 |
| 감사 | workspace AuditLog 설계 | 실제 구현 확인 후 확장 |
| DB | PostgreSQL 권장 설계, JSONField 활용 | 운영 엔진 확인, 금액은 정수 원 또는 Decimal |

```mermaid
flowchart TD
 A[Hanabok Workspace 공통 UI] --> B[Hanabok Members]
 A --> C[Hanabok ERP]
 A --> D[Hanabok Approval]
 A --> E[Office / Forms / Drive]
 B --> F[공통 조직 및 인증 권한]
 C --> F
 D --> F
 C --> D
 C --> E
 F --> G[(Django 운영 DB)]
 E --> H[비공개 문서 저장소]
 C -. 필요 시 Adapter .-> I[ERPNext]
```

### 2.1 보존 계약

`accounts.Profile`, `approvals.Document`, `DocumentLine`, `Attachment`의 기존 의미 및 URL을 보존한다. 기존 CHAIR 그룹과 `can_view_document`, `can_act_on_line` 정책을 유지한다. `Profile.role` 단독으로 권한을 판단하지 않는다. ERP 데이터는 기존 결재 열람권한에 자동 공개되지 않도록 추가 정책을 적용한다.

## 3. 참고 오픈소스

| 저장소 | 활용 후보 | 원칙 |
|---|---|---|
| [B1Admin](https://github.com/ChurchApps/B1Admin) | 교적 UI, 가족·그룹 화면 | 현재 프런트엔드 호환성 확인 후 선택 재사용 |
| [ChurchApps API](https://github.com/ChurchApps/Api) | 서비스 분리 및 교적 API | 실제 저장소 접근성과 라이선스 확인 |
| [ChurchCRM](https://github.com/ChurchCRM/CRM) | 교적, 가족, 출석, 헌금 모델 | 기능 및 데이터 구조 참고 |
| [ERPNext](https://github.com/frappe/erpnext) | 예산, 회계, 자산, 구매 | GPL-3.0 의무 검토, 초기에는 설계 참고 |
| [Frappe](https://github.com/frappe/frappe) | 권한, 업무흐름 | 설계 참고 |
| [Frappe Non Profit](https://github.com/frappe/non_profit) | 비영리 기부 및 후원 | 유지보수 상태 확인, 핵심 의존성으로 채택하지 않음 |

도입 전 각 저장소의 정확한 커밋, LICENSE, 의존성, 보안 상태, 재사용 대상 파일을 `docs/OPEN_SOURCE_REFERENCES.md`에 기록한다. 외부 저장소 전체 복제를 금지한다. 이번 기획서에서 외부 소스의 직접 이식 가능성은 검증하지 않았다.

## 4. Hanabok Members (교적관리)

### 4.1 기능 및 화면

| 화면 | 기능 | 단계 |
|---|---|---|
| 교적 대시보드 | 등록, 새가족, 가정, 목장, 출석 집계 | MVP |
| 성도 목록 | 검색, 상태·소속·직분 필터, 페이지네이션 | MVP |
| 개인 교적카드 | 기본정보, 등록·침례/세례·입교·직분 이력 | MVP |
| 가족 및 관계 | 세대, 배우자, 자녀, 보호자, 관계변동 | MVP |
| 목장·교구·부서 | 소속, 담당자, 시작/종료일 | MVP |
| Excel 가져오기 | 매핑, 중복 후보, 검토, 오류행 다운로드 | MVP |
| 새가족 | 방문→교육→등록→목장 배정 | 2차 |
| 출석 | 예배·목장·교육별 출석, 정정 이력 | 2차 |
| 목양 | 심방, 상담, 기도제목 (제한 권한) | 2차 |
| 양육 및 봉사 | 교육 수료, 봉사 신청/배정, 활동 이력 | 2차 |
| 성도 서비스 | 본인 정보 조회·수정 신청, 증명서 신청 | 3차 |

성도와 로그인 User는 별개다. 로그인하지 않는 성도와 아동도 교적 등록할 수 있게 하고 User 연결은 선택적으로 한다. 가족관계만으로 다른 가족의 상담·헌금 열람 권한을 부여하지 않는다. 탈퇴·이명·소천·휴면 상태는 교회 규정에 맞춰 관리하고 보유기간 종료 시 파기한다.

### 4.2 데이터 모델 제안

| 모델 | 핵심 필드 및 관계 |
|---|---|
| Member | church FK, member_no, user nullable FK/unique, name, contact, status, registered_at |
| Household | church FK, household_no, display_name |
| HouseholdMembership | member, household, relation, valid_from/to |
| MemberRelationship | from_member, to_member, relation, valid_from/to |
| MembershipHistory | member, event_type, date, note |
| ChurchGroup | church, name, type, optional department FK |
| GroupMembership | member, group, role, valid_from/to |
| MemberDepartment | member, 기존 Department FK, role, valid_from/to |
| AttendanceSession | church, group/department, event_date, type |
| AttendanceRecord | session, member, status; unique(session, member) |
| PastoralCare | member, assigned_staff, visibility, event_date, protected_note |
| EducationHistory / VolunteerHistory | member, program/service, period, status |

기존 DepartmentMembership은 로그인 계정의 업무 권한을 의미하므로 MemberDepartment와 구분한다. 권한 부여는 검증된 User 연결 및 관리자 승인에 의해서만 이루어진다.

## 5. Hanabok ERP (재정 및 운영관리)

### 5.1 메뉴 구성

재정 대시보드 / 예산 편성 / 예산 집행 / 지출결의 / 지급·증빙 / 정기지출 / 헌금 / 지정기금 / 회계 전표 / 은행 대사 / 결산 / 자산·비품 / 시설 / 보고서.


2026년 예산, 2026년 결산예상, 2027년 예산, 증감액, 산정근거, 비고를 별도로 유지한다. 2025년 결산은 세부 시트에서 가져오되 누락은 NULL로 저장한다. 예산/결산예상은 실제 거래나 확정 회계 전표로 변환하지 않는다.

| 원본 구분 | 예산 항목 (원문 기준) |
|---|---|
| 수입 | 십일조헌금, 주일헌금, 감사헌금, 선교헌금, 지정헌금, 절기헌금, 공간헌금, 기타 |
| 관리 | 월세관리비(세부 월세·관리비), 공과금, 비품 및 소모품, 사무기기용품, 식재료비, 차량 구입 · 유지비 |
| 재정 | 대표목사사례비, 대표목사목회비, 파트사역자사례비, 출장교육비, 회의비, 도서비, 대외협력비, 퇴직금, 건강비, 재정기타, 국민연금보조, 대표목사퇴직연금, 상여금, 사역보조금, 안식년준비기금 |
| 선교 | 선교헌금, 국내선교지원, 해외선교지원, 단기선교 후원 |
| 가족 | 새가족환영, 심방, 친교, 경조비 |
| 예배 | 강사사례비, 집회/특별예배/예식, 악기음향, 찬양팀 |
| 교육1 | 영아부, 유아유치부, 초등부, 중고등부(세부 시트 청소년부), 통합주일학교, 교사컨퍼런스 |
| 교육2 | 청년부, 목자대학, 하나복사역, 수련회, 목자회, 운영위원회의비, 목자회의비 |
| 기타 | 예비비, 지정헌금, 절기헌금, 공간헌금, 공간적립, 기타 |

조직(Department), 예산 분류(BudgetCategory), 회계 계정(Account), 기금(Fund)은 독립 차원이다. 수입·지출 양쪽의 동일 이름을 같은 회계 계정으로 자동 병합하지 않는다. 기타는 실제 부서로 단정하지 않고 공통 예산 분류로 관리한다.

### 5.3 Excel 가져오기 및 데이터 품질

1. 관리자만 비공개 업로드. 파일 크기/형식 검증, 매크로·외부링크 실행 금지.
2. 원본 파일 해시와 시트·셀 좌표, 원문, 저장된 숫자, 수식, 오류 상태를 staging에 보관.
3. 병합 셀의 그룹명 전파, 총계/소계 제외, 빈값과 0 구분, 중복 계정명은 방향·분류와 함께 매핑.
4. 총괄표와 세부표의 대응표를 만들고 월세+관리비 등 집계 수준의 차이를 처리한다. 교육1/2는 교육 시트의 구분을 유지한다.
5. 서버에서 합계 재계산 및 불일치 표시. 원본 수식은 실행하지 않으며 참조 오류를 0으로 대체하지 않는다.
6. 재정부 검토 화면에서 수정 제안, 채택 근거, 승인자를 기록. 미해결 핵심 불일치가 있으면 확정 금지.
7. 동일 파일 재업로드는 해시 및 업무 키로 중복 방지. 확정 버전을 덮어쓰지 않고 새 초안을 생성.
8. 원본 양식과 유사한 Excel 보고서를 DB로부터 생성. 사용자 입력 문자열의 수식 주입 방지.

#### 확인된 검토 사항 (원본을 조용히 수정하지 말 것)

| 위치 | 확인 사항 | 처리 |
|---|---|---|
| 수입예산 F3:G6, F12:G12 | #REF! 오류 | 원인 확인, 보조 계산 열로 보관 |
| 수입예산 E9/E10 vs 총괄표 E8/E9 | 절기헌금 800만 vs 900만, 공간헌금 200만 vs 100만 | 합계가 같아도 항목별 확인 필요 |
| 재정 G18 vs 총괄표 F34 | 증감액 335만 vs 479만, 신설 기금 144만 차이 | 합계 재계산 및 승인 |
| 가족 F4/I4 | 심방 50만 vs 비고 30만 | 편성액 확정 요청 |
| 교육 B6 vs 총괄표 B53 | 청소년부 vs 중고등부 | 동일 조직 여부 확인 |
| 교육 F13 vs 총괄표 E61 | 목자회 빈칸 vs 0 | 미편성/0 의미 확인 |
| 재정 H17 | 144만×7=1,008만, 목표 1,000만 | 목표/연간 적립액 조정 여부 확인 |
| 재정 H3 | 사례비 산정근거에 숫자 표기 오류 가능성 | 원문 유지, 재정부 확인 |
| 관리 H9 | 정기검사 2028년 예정 문구 | 발생연도와 2027 편성 정책 확인 |

## 6. 예산 편성·정기지출·기금

### 6.1 예산 생명주기

DRAFT → REVIEW → APPROVED → ACTIVE → CLOSED. 확정 후 수정은 추경/전용 요청으로 승인하고 변경 전후 금액과 사유를 보존한다. 이전 결산 실적, 예산 대비 집행률, 다음 연도 산정근거를 조회한다. 부서 담당자는 자기 부서의 초안만 작성하고 재정부가 총괄한다. 최종 승인자는 교회 규정으로 설정한다.

### 6.2 정기지출

관리 시트의 월세, 인터넷, KT텔레캅, 정수기, 복사기 임대료, 차량할부금 및 재정·선교 시트의 반복 지출을 관리한다. 산정근거는 원문을 보존하고 반복 규칙은 관리자 검증 후 구조화한다. 계약 시작/종료일, 주기, 지급일, 예상액, 실제액, 수취처, 증빙, 승인 정책을 기록한다. 차량할부 종료 및 선교지원 종료 조건처럼 연도를 넘는 계약도 관리한다.

정기지출은 승인된 계획에서 지급 예정 건을 생성하되 자동 송금 또는 무조건 자동 승인하지 않는다. 월별 고유키(schedule_id, occurrence_date)로 중복 생성 방지. 변동 비용, 연 4회 비용, 연도별 금액 변경 및 중단을 지원한다.

### 6.3 지정헌금과 적립기금

지정헌금, 절기헌금, 공간헌금, 공간적립, 안식년준비기금, 예비비를 구분한다. 절기헌금 지출의 수입 50% 편성, 공간적립 월 50만원 및 연말 이월금 관련 비고 등은 원문 정책 후보로 저장하고 확정 전 자동 적용하지 않는다. 기금 원장에서는 목적 제한, 기초 잔액, 수입, 사용, 내부 이체, 기말 잔액을 관리한다. 내부 계좌이체나 적립을 일반 비용으로 중복 인식하지 않는다.

## 7. 전자결재 연동 상세

현행 Document에는 금액/예산 FK가 없다. 기존 상태 DRAFT, SUBMITTED, IN_PROGRESS, REJECTED, COMPLETED와 CONSULT/APPROVE/RECEIVE 결재선을 그대로 활용한다. `approvals.services.create_document_with_lines_and_files()` 재사용 가능 여부를 확인한다.

```mermaid
flowchart TD
 A[지출 신청 초안] --> B[예산항목·금액·증빙 검증]
 B --> C{가용 예산 충분?}
 C -- 아니오 --> D[추경/초과 승인 요청]
 C -- 예 --> E[상신 및 예산 예약]
 E --> F[기존 협의·순차 결재]
 F -- 반려 --> G[예약 해제 및 이력]
 F -- 완료 --> H[재정부 지급 대기]
 H --> I[실제 지급 확인 및 증빙]
 I --> J[집행 확정 및 회계 전표]
 J --> K[은행 대사·결산·보고]
```

### 7.1 정책

- ExpenseRequest와 ExpenseRequestLine은 하나의 지출결의에 복수 예산항목 분할을 허용한다. 승인 대상 금액과 계정, 문서 버전은 상신 시 불변 스냅샷으로 고정한다.
- 가용 예산 = 승인된 최신 편성액 − 집행 확정액 − 활성 예약액. 예약액은 지급 시 집행액으로 전환하여 중복 차감하지 않는다.
- 상신과 예약 생성은 동일 DB 트랜잭션에서 처리한다. PostgreSQL row lock 등으로 동시 신청 초과 집행 방지. 결재 반려/취소 시 예약 해제; 완료는 지급 승인이지 지급 완료가 아니다.
- 승인 이후 금액 변경은 기존 승인본 수정이 아니라 재기안 또는 별도 변경 승인. 부분 지급, 지급 취소, 환불, 연도 변경은 별도 이벤트로 처리한다.
- 결재 서비스의 상태 전이 연결점에 idempotent 동기화 로직을 둔다. 기존 URL 경유 결재도 누락되지 않게 검증한다. 실패 복구용 대사 작업 및 오류 대기열을 제공한다.
- 작성자·결재자·지급 담당자의 역할 분리를 기본으로 하며 예외는 승인된 정책과 감사로그로 기록한다.

### 7.2 업무 예시 (내부용)

국내선교지원 연간 초안 17,700,000원에서 지출 300,000원을 상신하는 가상 사례: 기존 집행/예약이 0원일 경우 상신 후 가용액 17,400,000원. 반려하면 17,700,000원 복원. 승인 후에도 예약으로 유지하고 실제 지급 시 예약 0원, 집행 300,000원으로 전환한다. 실제 교회 거래 기록이 아니다.

## 8. ERP 데이터 모델 및 회계

| 모델 | 핵심 역할 |
|---|---|
| FiscalYear | 교회, 회계기간, 마감 상태 |
| BudgetCategory / BudgetItem | 수입·지출 방향, 분류, 원문 명칭, 안정적 코드 |
| BudgetVersion | 회계연도, 버전, 상태, 승인자, 원본 참조 |
| BudgetLine | 버전, 항목, 부서 nullable, 기금 nullable, 금액, 산정근거 |
| BudgetAdjustment | 추경·전용 요청, 이전/변경 금액, 결재문서 |
| BudgetReservation | 지출라인, 예약/해제/전환액, 이벤트 |
| ExpenseRequest / ExpenseRequestLine | 기존 Document FK, 신청자, 예산 배분, 지급 상태 |
| Payment / PaymentAllocation | 실제 지급일, 금액, 수단, 지출라인, 증빙 문서 참조 |
| RecurringExpense / Occurrence | 반복 규칙, 예정 건, 지급 연결 |
| Fund | 목적 제한 및 적립 목표 |
| Donation / DonationAllocation | 헌금일, 선택적 성도 FK, 익명 지원, 목적·금액 |
| Account | 회계 계정과목, 유형, 상위 계정 |
| JournalEntry / JournalLine | 전표, 차변/대변, 원천 거래, 상태, 취소전표 참조 |
| BankTransaction / Reconciliation | 은행거래 원본키, 연결 전표, 대사 상태 |
| Asset / Facility / FacilityReservation | 자산 및 시설, 예약 충돌 관리 |
| ImportBatch / ImportRow | 원본 해시, 셀 좌표, 검토·매핑 이력 |

금액은 원 단위 정수 또는 DecimalField. 모든 모델의 교회 범위, 고유키, 참조 무결성 및 인덱스를 설계한다. 예산 분류와 회계 계정 매핑은 재정부 검증을 거친다. 복식부기 도입 시 차변=대변, 확정 전표 불변, 역분개/정정전표, 마감기간 잠금, 기초잔액 및 은행 대사를 필수로 한다. 현금주의/발생주의 및 지정기금 처리 기준은 교회 재정부와 회계 전문가가 결정한다.

초기 MVP는 예산 통제 및 지급 보조 시스템이며 법정 회계·기부금영수증·세무 자동화 완성품으로 간주하지 않는다. 기존 오직 ERP 내보내기 자료로 월별/연간 대사 후 회계 원장 전환을 별도 승인한다.

## 9. 권한·개인정보·감사

| 역할 | 허용 범위 |
|---|---|
| 성도 | 본인 교적 및 본인 헌금 조회(검증된 연결), 수정 신청 |
| 목자 | 담당 목장 최소 교적·출석, 허용된 심방 정보 |
| 교적담당 | 교적·가족·조직 업무, 상담/헌금 기본 불가 |
| 교역자 | 담당 목양 범위, 별도 상담 권한 |
| 위원회 담당 | 자기 부서 예산 조회·신청, 허용된 증빙 |
| 결재권자 | 지정 결재문서 및 승인에 필요한 최소 재정 정보 |
| 재정부 | 재정·지급·회계·헌금, 상담 기본 불가 |
| 감사자 | 승인된 범위 읽기 전용, 감사로그 |
| 기술 관리자/개발자 | 시스템 운영 최소 권한, 원칙적으로 실제 교적/재정 열람 불가 |

서버에서 객체 단위 권한을 강제하고 UI 숨김에 의존하지 않는다. 결재문서의 기존 권한과 ERP 신규 권한을 각각 검사한다. 상담·신앙정보·헌금·사례비·아동정보의 분리, 최소 수집, 처리 근거 및 보유기간 검토, 민감정보 보호조치, 관리자 MFA, 세션 보호, HTTPS, 암호화 백업 및 복구 테스트를 수행한다. 내보내기/열람 감사로그에는 민감한 원문을 기록하지 않는다. 증빙 다운로드는 인증 및 객체 권한 검증 후 제공한다. 실제 자료를 AI/MCP나 Dev Studio에 전달하지 않는다.

## 10. API 및 UI 계약 (제안)

기존 `/api/v1/` 규칙을 확인하고 맞춘다. 아래 경로는 구현 후보이며 현재 존재한다고 가정하지 않는다.

| API | 동작 |
|---|---|
| GET/POST /api/v1/members/ | 교적 목록·등록 |
| GET/PATCH /api/v1/members/{id}/ | 교적 상세 및 수정 |
| POST /api/v1/members/imports/ | Excel staging |
| GET /api/v1/erp/budgets/ | 회계연도·부서별 예산 |
| POST /api/v1/erp/budget-imports/ | 예산 파일 검토용 업로드 |
| POST /api/v1/erp/budget-versions/{id}/approve/ | 권한 및 검증 후 확정 |
| POST /api/v1/erp/expenses/ | 지출 신청 초안 |
| POST /api/v1/erp/expenses/{id}/submit/ | 결재 상신 및 예산 예약 |
| POST /api/v1/erp/expenses/{id}/payments/ | 지급 확인 |
| GET /api/v1/erp/reports/budget-execution/ | 편성·예약·집행·가용액 |

서버 페이지네이션, 검색, 정렬, 금액 검증, 충돌 오류, 요청 idempotency, 객체 권한, 교회별 범위를 적용한다. 관리자 웹은 기존 레이아웃을 사용하며 성도 모바일에는 본인 서비스만 노출한다. 재정 대시보드는 회계연도/위원회 필터, 계획·실적·예약·가용액, 지급 대기, 오류 및 대사 상태를 제공한다. 예산 초안에는 명확한 초안 표시를 한다.

## 11. 구현 구조 (제안)

```text
backend/
  accounts/                 # 기존 보존
  approvals/                # 기존 보존, 승인 연동점 최소 수정
  workspace/                # 공통 조직·문서·감사 재사용
  devstudio/                # 기존 보존
  members/                  # 신규
    models.py
    services.py
    permissions.py
    tests/
  erp/                      # 신규
    models/
    services/
    importers/
    permissions.py
    tests/
frontend/src/
  features/members/         # 실제 구조에 맞춰 조정
  features/erp/
docs/
  CHURCH_ERP_CHMS_PLAN.md
  CHURCH_MEMBERS.md
  CHURCH_ERP.md
  BUDGET_MANAGEMENT.md
  ERP_APPROVAL_INTEGRATION.md
```

## 12. 개발 로드맵 및 Task 분해

| ID | 산출물 | 선행 작업 / 완료 조건 |
|---|---|---|
| CORE-01 | 기존 모델·API·권한 조사, ADR | 실제 workspace 및 approvals 서비스 확인, 기존 테스트 기준선 |
| SEC-01 | 권한 매트릭스 및 가상 데이터 | 교회/부서/민감정보 범위 검증 |
| ERP-01 | 예산 모델 및 Excel staging | CORE-01, 불일치 탐지·중복 방지 |
| ERP-02 | 예산 편성·검토·확정 UI | ERP-01, 총괄/세부 재계산 일치 |
| ERP-03 | 전자결재 연동·예약 | ERP-02, 반려/동시 요청 테스트 |
| CHMS-01 | 교적·가족·조직 연동 | CORE-01, SEC-01, User 선택적 연결 |
| CHMS-02 | 교적 UI·Excel 이관 | CHMS-01, 중복·권한 검증 |
| CHMS-03 | 목장·새가족·출석·목양 | CHMS-02, 담당 범위 권한 |
| ERP-04 | 지급·증빙·정기지출 | ERP-03, 지급 중복 방지 |
| ERP-05 | 헌금·기금 관리 | ERP-04, CHMS-01, 별도 열람권한 |
| ERP-06 | 회계·대사·결산 | 재정부 기준 확정, 병행 검증 |
| ERP-07 | 자산·시설·구매 | ERP 핵심 안정화 |
| OPS-01 | 운영 이관·복구 리허설 | 보안·회귀·재정 대사 통과 및 승인 |

교적관리와 예산 MVP는 공통 조직 구조가 확정된 뒤 병행 개발한다. 초기 목표는 예산 조회/편성, 지출 신청 및 예산 통제, 성도·가족·소속 관리다. 전체 기능을 한 번에 구현하지 않는다.

## 13. 테스트 및 인수 기준

- 기존 회귀: `python manage.py test accounts approvals workspace -v 2` (저장소의 실제 가상환경 명령 사용), devstudio 및 신규 앱 테스트 추가.
- 프런트엔드: `npm run build`, 기존 타입·단위·E2E 테스트 스크립트 확인 후 실행.
- 예산: 총계 재계산, 수입/지출 동명 항목 분리, 원본 오류 표시, 빈값/0, 재업로드 중복, 확정 버전 불변.
- 결재: 기존 협의·순차 승인·수신 정책 유지, 반려/취소 예약 해제, 결재 완료와 지급 분리, 중복 전표 금지.
- 동시성: PostgreSQL 환경에서 여러 상신이 동일 예산을 초과하지 않는지 검증 (SQLite 테스트만으로 대체 불가).
- 지급: 부분 지급, 환불, 취소, 반복 발생 건 중복, 연도 마감 검증.
- 교적: 로그인 없는 성도, 가족관계, 중복 인물 검토, 아동정보 제한, 부서 이동 이력.
- 보안: 직접 URL/API 접근, 다른 부서·교회 데이터 조회, 다운로드, 권한 상승, 로그·백업 노출 방지.
- 회계: 차대 균형, 역분개, 기초잔액, 은행 대사, 기존 ERP 보고서 비교. 재정부 서면 인수 확인.
- 복구: DB와 증빙 파일의 백업·복원 테스트, 이관 실패 시 롤백 절차 확인.

## 14. 배포·운영 및 비용

기존 배포 구성과 DB 엔진을 먼저 확인한다. Cloudflare 프런트엔드 설정이 있다는 사실만으로 Django 운영 배포가 완료되었다고 판단하지 않는다. 기존 서버와 PostgreSQL을 재사용하는 단일 백엔드 방안을 우선하고, 새 유료 서비스나 Frappe 서버는 승인 전 생성하지 않는다. 실제 월 비용은 DB 용량, 문서 저장량, 백업, 트래픽, 운영 서버 요금 확인 후 산정한다. 매일 백업과 정기 복구 점검 주기를 운영 정책에서 확정한다.

공개 저장소에는 합성 fixture만 보관한다. 원본 예산과 교적 자료는 관리자 전용 비공개 저장소에서 업로드하며, 운영 DB 마이그레이션·배포·데이터 삭제는 명시적 승인 후 진행한다. AGENTS.md의 기본 로컬 main 작업 규칙을 준수하되 협업 Task는 사용자 승인된 별도 브랜치에서 PR로 진행한다. 이번 요청은 문서 작성만이며 GitHub 변경이나 배포를 수행하지 않는다.

## 15. Codex 실행 지시서

다음 작업을 수행하라.

1. `AGENTS.md`, `README.md`, `docs/archive/ARCHITECTURE.md`, `docs/archive/DATABASE_SCHEMA.md`, `docs/archive/EAPPROVAL_INTEGRATION.md`, `docs/OPEN_SOURCE_REFERENCES.md`, `docs/archive/SECURITY.md`, `todo/ROADMAP.md`를 읽고 현재 main의 실제 구현과 문서 차이를 확인하라.
2. 기존 accounts/approvals/workspace/devstudio 및 프런트엔드의 모델·URL·권한·테스트를 조사하고 CORE-01 결과를 문서화하라. 확인되지 않은 모델을 구현된 것으로 가정하지 말라.
3. 본 기획서의 공개용 사본에는 실금액과 개인정보를 제외하라. 실제 예산 파일은 로컬/운영 관리자 입력 자료로만 취급하라. 테스트는 구조가 같은 합성 엑셀로 수행하라.
4. B1Admin, ChurchCRM, ERPNext 등 참고 프로젝트의 라이선스와 재사용 범위를 검토하여 기록하라. 외부 ERP 전체를 설치하지 말라.
5. 기존 공통 조직·권한을 재사용하는 members 및 erp 모듈 설계 ADR을 작성하라. 신규 앱의 교적 및 예산 모델과 API 계약을 제시하라.
6. ERP-01/02와 CHMS-01/02를 우선 구현하고 ERP-03에서 기존 결재 서비스와 예산 예약을 연결하라. 상태 전이·트랜잭션·중복 방지 및 권한 검증을 먼저 테스트하라.
7. 확정 예산과 실제 지급/회계 전표를 구분하라. 원본 불일치를 자동 수정하지 말고 검토 화면에 노출하라.
8. 기존 회귀 테스트 및 신규 테스트, 프런트엔드 빌드를 실행하라. 실패/미확인 사항을 명시하고 ADR, CHANGELOG, ROADMAP, DATABASE_SCHEMA를 갱신하라.
9. 승인 없는 운영 마이그레이션, 배포, 실제 데이터 이관, 유료 서비스 개설, main 원격 병합을 금지한다. 브랜치 전략은 사용자 승인 및 AGENTS 규칙에 따른다.
10. 작업 종료 시 변경 파일, 테스트 결과, 보안 검증, 미해결 사항, 다음 Task 및 운영 승인 필요 항목을 보고하라.

## 16. 참고 근거 및 미확정 사항

- [저장소 README](https://github.com/kim130727/saenuree3/blob/main/README.md)
- [AGENTS.md](https://github.com/kim130727/saenuree3/blob/main/AGENTS.md)
- [DB 설계](https://github.com/kim130727/saenuree3/blob/main/docs/DATABASE_SCHEMA.md)
- [전자결재 통합 설계](https://github.com/kim130727/saenuree3/blob/main/docs/EAPPROVAL_INTEGRATION.md)
- [전자결재 모델](https://github.com/kim130727/saenuree3/blob/main/backend/approvals/models.py)
- 내부 자료: 2027년 예산안 총괄표 초안 Excel, 9개 시트. 저장된 셀 값과 원문을 검토했으며 Excel 전체 수식 재계산 또는 회계감사는 수행하지 않았다.

미확정: 실제 교적 양식 및 기존 ERP 내보내기 구조, 회계 기준, 최종 결재선, 예산 불일치 해소, 민감정보 접근 규정, 실제 배포/DB 구성, 외부 OSS 라이선스 및 재사용 가능 범위. 본 문서의 모델·API·Task·UI는 설계 제안이며 기존 코드에 이미 구현되었다는 의미가 아니다.
