# 하나복 공통 연동 규격 v1

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

> **이전 설계 기록** · 기존 서버 연결과 업무 기능을 중단했다. 이 문서의 서버 실행·배포 절차는 현재 적용하지 않는다. [현재 실행 방법](../../README.md)

첫 절부터 오류 처리까지는 현재 Django 호스트의 동작을 기록한다. 마지막 절의 신규 경로는 [통합 기획안](HANABOK_PLAN.md)의 개발 제안이다. [경로 목록](../../contracts/v1/routes.json)은 제품 간 사용 빈도가 높은 경로를 Django 이름과 짝지어 고정한다. 계약 테스트 (과거 경로 `../backend/workspace/test_hanabok_contracts.py`)가 URL 역변환과 실제 세션 동작을 확인한다. 제품 내부의 모든 API 목록은 각 앱의 `urls.py`에서 확인한다.

## 세션과 요청

1. `GET /api/v1/me/`로 초기 상태를 읽는다. 비로그인도 200이며 `authenticated=false`, `user=null`, `church={id,name,slug}`, `csrf_token`이 온다.
2. `POST /api/v1/auth/login/`에 JSON `{"username":"demo","password":"<입력값>"}`을 보낸다. 브라우저는 쿠키를 포함하고 변경 요청에 `X-CSRFToken`을 보낸다. 로그인 후 응답의 새 토큰을 사용한다.
3. 로그인 응답의 `user`는 `id, username, email, display_name, is_superuser, groups, roles, departments`를 포함한다. 소속 항목은 `department_id, department__name, department__code, role, is_primary`다. `GET /api/v1/departments/`는 접근 가능한 활성 부서를 `departments`로 돌려준다.
4. `POST /api/v1/auth/logout/` 후 사용자별 화면 상태를 비운다. 기존 세션으로 보호된 목록을 재조회하면 401이다. 로그인 쿠키와 CSRF 토큰을 독립 저장소, 로그, 릴리스 파일에 넣지 않는다.

기본 클라이언트는 `frontend/src/api/client.ts`다. JSON 요청은 `application/json`, 파일 업로드는 브라우저가 경계를 설정하는 `FormData`, 바이너리 저장은 `application/octet-stream`을 사용한다. 파일 및 CSV 응답에 JSON 파서를 적용하지 않는다.

## 식별자와 권한

| 값 | 의미와 사용 범위 |
|---|---|
| `church.id` / `slug` | 설치 DB의 교회 PK와 식별 문자열. 서버가 교회 범위를 결정한다. |
| `user.id` | 로그인 계정 PK. 결재선의 협의자·결재자·수신자에 사용한다. |
| `member.id` / `member_no` | 교인 PK와 교회 내 고유 교적번호. `member.user_id`는 선택적 일대일 연결이다. |
| `department.id` | 업무 부서 PK. 교적 그룹, 가정 또는 교인의 부서 소속과 구별한다. |
| `doc_id` / `approval_id` / `expense_id` | 편집 문서, 결재 문서, 지출 신청의 서로 다른 PK다. 응답의 연결 필드를 사용한다. |

PK는 설치 내부 정수다. 세 제품은 운영 호스트의 같은 DB를 통해 연결된다. 데모의 가상 ID를 운영 데이터에 반영하지 않는다. 이름이나 전화번호가 같다는 이유로 자동 연결하지 않는다.

권한은 서버가 매 요청에 재검사한다. `approvals.permissions.is_chair`는 슈퍼유저 또는 `User.groups`의 `CHAIR`를 확인한다. `Profile.role`과 클라이언트의 `roles`는 결재 권한 판정에 사용하지 않는다. 문서별 `can_view_document`, 결재선별 `can_act_on_line`과 서비스의 순서 검사를 유지한다. Office 열람·편집, 재정 권한, 교적 관리·목양 권한은 각 앱의 `permissions.py`를 따른다.

## 제품별 입출력

아래 경로는 `/api/v1/` 기준이다. 중괄호는 실제 PK로 치환한다. 예시는 가상 데이터다.

| 호출 | 요청 | 성공 응답 |
|---|---|---|
| `GET documents/` | 선택적으로 `scope`, `doc_type`, `q` | `documents` 배열, 최대 50건 |
| `GET documents/{doc_id}/content/` | 문서 열람 권한 | 원본 바이트와 `ETag`, `X-Document-Version` 헤더 |
| `PUT documents/{doc_id}/content/` | 바이트, 직전 `X-Expected-ETag`, 선택적 `X-Save-Note` | `document`의 새 `version`, `remote_etag`, `content_sha256` |
| `POST documents/{doc_id}/submit-approval/` | `{"consultants":[],"approvers":[7],"receivers":[]}` | 201, `approval_document`와 `snapshot` |
| `GET approvals/summary/` | 현재 사용자 | `inbox`, `my_documents`, `received`, `completed`, `rejected`, `legacy_links` |
| `POST approvals/{approval_id}/action/` | `action`은 `approve`, `reject`, `withdraw`, `redraft` 중 하나. `comment` 선택 | `approval_document`의 ID와 상태 |
| `POST erp/expenses/` | `{"budget_version_id":2,"department_id":3,"title":"교육비","lines":[{"budget_line_id":4,"amount":10000}]}` | 201, `expense`. 금액은 원 단위 정수 |
| `POST erp/expenses/{expense_id}/submit/` | `{"consultant_ids":[],"approver_ids":[7],"receiver_ids":[]}` | `expense.approval_document_id`로 결재 추적 |
| `GET members/` | `q`, `status`, `position`, `department_id`, `page`, `page_size` 선택 | `members`, `pagination`, `summary`, `can_manage`, `can_import`. 기본 25건, 최대 100건 |
| `POST members/imports/` → `POST members/imports/{batch_id}/apply/` | 첫 요청에 `file`, 검토 후 두 번째 요청 | 201과 `batch.summary`, 적용 후 `created`, `skipped` |

Office 문서 상신과 ERP 지출 상신의 필드명이 다르다. 두 요청 모두 계정 ID를 전달한다. 승인 스냅샷의 바이트와 해시는 이후 원본을 수정해도 바뀌지 않아야 한다.

## 오류 처리

| 상태 | 호스트의 처리 |
|---|---|
| 400 | 형식과 업무 규칙을 확인하고 `detail`을 표시한다. |
| 401 | 비밀번호 오류 또는 세션 만료를 구별하고 재인증한다. |
| 403 | 권한 또는 CSRF 실패를 확인한다. 응답이 HTML일 수 있다. |
| 404 | 대상이 없거나 현재 범위에서 찾을 수 없다. |
| 409 | 문서 충돌은 `code=CONFLICT`를 반환한다. 편집본을 보존하고 최신본을 다시 읽는다. ERP는 예산 부족 등 충돌 사유를 확인한다. |
| 5xx 또는 연결 끊김 | 처리 결과가 불확실한 상신·지급·가져오기 요청은 현재 상태를 조회한 뒤 재시도 여부를 결정한다. |

저장 시 마지막으로 읽은 ETag가 있으면 반드시 전달한다. 호스트의 기존 바이너리 클라이언트는 저장 실패를 상태 코드가 담긴 예외로 전달하므로 편집기에서 서버의 JSON 오류 객체가 항상 제공된다고 가정하지 않는다.


## 첫 개발용 제안 API · 아직 미구현

이 절의 경로는 설계안이다. [현재 고정 경로](../../contracts/v1/routes.json)와 분리한다. Django 구현과 권한 테스트가 완료된 경로만 고정 목록에 추가한다. [화면용 타입](../../contracts/v1/ports.ts)은 HTTP 응답을 화면에서 쓰기 좋게 변환한 인터페이스다. 데모는 [메모리 예제](../../contracts/v1/demo.ts)에서 호출한다.

| 제안 요청 | 권한과 입력 | 응답 및 실패 처리 |
|---|---|---|
| `GET /api/v1/members/me/` | 현재 로그인 세션 | `{state}` 또는 `{state:"LINKED",member:{id,name,birth_date,address,updated_at}}`. 미연결·심사 중·반려 시 교인 정보 제외 |
| `POST /api/v1/members/link-requests/` | 현재 로그인 계정으로 빈 객체 전송 | 201, `{state:"PENDING"}`. 중복 신청·기연결은 409. 후보 검색 결과 제외 |
| `GET /api/v1/members/link-requests/` | 연결 심사 권한 | `{requests:[{request_id,user_id,display_name}]}`. 담당자만 교적 검색으로 후보를 대조 |
| `POST /api/v1/members/link-requests/{id}/decision/` | 담당자, `{"approve":true,"member_id":42}` 또는 `{"approve":false}` | 200, 변경된 상태. 동일 계정·교인의 중복 연결과 만료된 신청은 409 |
| `PATCH /api/v1/members/me/` | 연결된 성인 본인, `{address,expected_updated_at}` | 200, `{member}`. 다른 필드는 400, 권한 없음 403, 오래된 버전 409 |
| `GET /api/v1/erp/payment-queue/?page=1` | `can_confirm_payment`. 후속 필터 `department_id`, `approved_from`, `approved_to` | `{items,count,remaining_total}`. 페이지 크기 25건 제안. 건수와 잔액은 동일 조건의 전체 집계 |

회원의 계정과 교회는 서버가 결정한다. 심사 시 신청자 본인이 자기 요청을 승인하지 못하도록 제한한다. 동일한 계정이나 교인에 대해 동시 연결을 시도하면 하나만 성공해야 한다. 승인·반려·해제·개인정보 변경은 주체, 대상 ID, 항목명, 시각, 결과만 감사 대상으로 삼고 주소·생년월일 원문은 남기지 않는다. 연결 해제는 권한과 확인 절차를 확정한 후 별도로 정의한다.

### 실제 지급 확인은 기존 경로 사용

`POST /api/v1/erp/expenses/{expense_id}/payments/`에 `{"amount":100000,"reference_no":"DEMO-31-A"}` 형태로 원 단위 금액과 참조번호를 보낸다. `paid_date`, `method`, `note`도 받을 수 있다. 기존 성공 응답은 201과 `payment`, `expense`다. 현재 서버는 참조번호를 생략할 수 있으며 중복 참조·초과 지급은 400으로 거부한다. 첫 화면에서는 같은 지급 시도에 같은 참조번호를 유지하고 응답이 불명확하면 먼저 처리 내역을 확인한다. 서버에서 빈 참조를 금지하려면 기존 호출처와 호환성을 먼저 확인한다.

`PaymentsPort.confirm`은 최소 입력만 받는다. 지급일·수단·메모를 선택하는 화면과 처리 이력 조회를 구현하기 전에 타입과 예제를 확장한다. 대기함의 승인일 필터는 실제 최종 결재 시각의 출처를 정한 뒤 제공한다. 신청일이나 수정일을 임의로 승인일로 대체하지 않는다.

### 예제의 범위

`createMembersDemo()`는 가상 회원 1명과 심사자 시점을 공유한다. `createPaymentsDemo()`는 승인된 30만 원 한 건에서 시작한다. `createOfficeDemo(bytes)`는 문서 한 개의 바이트 복제와 버전 충돌을 재현한다. 예제의 예외 문자열은 UI 시험용이며 Django의 실제 오류 형식은 위 표를 따른다. 실제 권한 검사, 동시성, 결재 및 파일 형식 호환성은 호스트 또는 편집기에서 별도로 확인한다.
