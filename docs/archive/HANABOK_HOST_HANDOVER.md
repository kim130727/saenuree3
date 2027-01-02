# saenuree3 첫 개발 지침

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

> **이전 설계 기록** · 기존 서버 연결과 업무 기능을 중단했다. 이 문서의 서버 실행·배포 절차는 현재 적용하지 않는다. [현재 실행 방법](../../README.md)

[통합 기획안](HANABOK_PLAN.md) · [공통 구조](HANABOK_ARCHITECTURE.md) · [연동 규격](HANABOK_API_CONTRACTS.md) · [검증 명령](../HANABOK_VERSION_POLICY.md)

## 호스트에 남는 업무

`backend/accounts`, `approvals`, `workspace`, `members`, `erp`와 Django 템플릿·서비스·권한·마이그레이션은 모두 호스트에 둔다. 기존 `User.groups`의 `CHAIR`, `can_view_document`, `can_act_on_line` 규칙과 `/accounts/`, `/approvals/`, `/admin/`을 유지한다. 교적 연결로 부서 권한을 부여하지 않는다. 웹 제품 패키지는 호스트가 전달하는 기능만 호출한다.

## 작업 1 · 계정 연결과 개인정보

1. `backend/members/models.py`의 선택적 일대일 `Member.user`를 재사용한다. 신청 이력은 교회, 신청 계정, 처리 상태, 처리자와 시각을 가진 별도 모델로 설계한다. 심사 전 교인 후보를 회원에게 공개하지 않는다.
2. `members/permissions.py`에서 심사 권한을 명시하고 `members/services.py`에서 승인·반려를 트랜잭션으로 처리한다. 자기 승인과 이미 연결된 교인·계정의 덮어쓰기를 막는다. 교인 생성의 `user_id` 입력 등 우회 연결 경로도 확인한다.
3. `members/views.py`에 본인 전용 응답을 추가한다. 기존 `api_member_detail`의 관리자용 `_serialize_member(include_detail=True)`가 일반 본인 조회에도 쓰인다. 내부 메모 등 불필요한 필드를 가리고 자격별 테스트를 먼저 추가한다.
4. 주소만 허용하는 전용 수정 경로를 둔다. 서버에서 `request.user`로 교인을 결정하고 잠금 후 `updated_at`을 대조한다. 기존 관리자의 동시 수정에도 같은 버전 검사를 적용할 방법을 마련한다. `accounts`의 기존 프로필 편집, 템플릿과 마이페이지의 중복 입력을 조사한다.
5. `frontend/src/api/`에서 `MembersPort`와 `LinkReviewPort`를 구현하고 새 UI를 연결한다. 연결 승인 직후, 계정 전환, 연결 해제와 로그아웃 시 캐시된 개인정보를 무효화한다.

**통과 조건**  두 계정이 같은 교인에게 연결을 시도해도 동시 승인 결과는 한 건이다. 연결 전·해제 후에는 개인정보 응답이 없다. 타인 ID, 직분, `user_id`, 생년월일을 본인 수정에 끼워 보내도 DB가 바뀌지 않는다. 마이페이지와 담당자 화면에서 같은 주소를 읽는다.

## 작업 2 · 지급 대기함

1. `backend/erp/views.py`의 지출 목록은 100건을 먼저 제한한다. 별도 조회에서 교회·재정 권한·최종 승인·미지급 조건을 DB에 적용한다. `ExpenseRequest` 단위로 지급 합계를 계산하고 상세 행과의 조인 때문에 금액이 곱해지지 않도록 시험한다.
2. `backend/erp/services.py`의 `submit_expense_request`, `sync_expense_from_approval_document`, `confirm_expense_payment`와 `backend/approvals/services.py`의 동기화 훅을 재사용한다. 지급 직전에도 승인 연결과 잔액을 재확인한다. `submitted_snapshot_json`과 연결 문서가 일치하지 않으면 확인 대상으로 둔다.
3. 기존 전자결재 작성 화면에 ‘지출결의서’ 진입점을 추가한다. ERP와 동일한 작성 흐름에서 지출을 생성한 뒤 상신한다. 상신 실패 시 기존 초안을 재사용하고 새 지출과 결재를 중복 생성하지 않는다. 비재정 문서는 기존 경로를 유지한다.
4. `PaymentsPort`를 연결하고 변경 후 목록과 합계를 다시 조회한다. 재정 권한만으로 기존 결재 원문에 대한 열람 권한이 생기지 않는다.

**통과 조건**  101건 이상에서 마지막 미지급 건도 합계에 포함된다. 승인 훅 중복 호출·일부 지급·초과 지급·권한 해제·반려·회수와 같은 참조번호 재사용을 검증한다. PostgreSQL 잠금 검사는 운영 DB와 분리한다.

## 첫 개발 요청문

> 이 저장소의 AGENTS.md와 docs/HANABOK_PLAN.md, HANABOK_API_CONTRACTS.md, HANABOK_HOST_HANDOVER.md를 읽고 작업 1의 본인 조회 권한 테스트부터 구현해 주세요. 현재 응답의 민감 필드를 점검하고 계정 연결 심사와 주소 수정까지 로컬 테스트 DB에서 검증해 주세요. 세 외부 저장소, 운영 DB, 기존 결재 권한은 그대로 유지하세요. 실제 배포는 하지 마세요.
