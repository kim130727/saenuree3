# 새누리3교회 공통 Firestore

[Firebase 콘솔](https://console.firebase.google.com/project/saenuree3/firestore/databases/-default-/data) · [권한 규칙](../firestore.rules) · [색인](../firestore.indexes.json) · [테스트](../frontend/tests/firestore.rules.test.mjs)

## 적용 범위

`saenuree3`의 기본 데이터베이스는 서울(asia-northeast3)의 Firestore Native Standard다. 무료 사용 대상이며 삭제 보호를 켰다. Cloud Firestore 규칙과 색인만 배포했다. [호스트](../frontend/src/host/services.ts)가 웹 앱 하나에서 기본 DB 참조를 만든다. 플러그인은 DB 클라이언트나 인증 정보를 받지 않는다.

실제 생성한 문서는 `churches/saenuree3` 한 건이다. 이름은 새누리3교회, schemaVersion은 정수 1, timeZone은 Asia/Seoul, currency는 KRW다. [Firestore 데이터 모델](https://firebase.google.com/docs/firestore/data-model)에 따라 하위 컬렉션은 첫 문서가 저장될 때 나타난다. 빈 컬렉션을 표시할 목적으로 예시 계정이나 가상 재정 자료를 넣지 않는다.

기존 로그인과 업무 저장은 Django와 PostgreSQL에서 계속 처리한다. Firebase Authentication 연동이나 실제 사용자 권한 부여는 하지 않았다. Django 세션만으로는 Firestore 직접 접근 권한이 생기지 않는다.

## 공통 경로와 접근 범위

아래 경로는 모두 `churches/saenuree3/` 아래에 둔다. 식별자는 문자열이며 날짜와 시각은 Firestore Timestamp, 금액은 원 단위 정수다. 표는 서버가 지켜야 할 데이터 계약이다. 클라이언트 쓰기는 preferences에서만 허용한다.

| 경로 | 문서 필드 | 웹 SDK에서 허용하는 조회 |
|---|---|---|
| access/{uid} | active, roles[], departmentIds[] | 서버 전용 |
| users/{uid} | displayName, updatedAt | 본인 한 건 |
| preferences/{uid} | home, updatedAt | 본인 한 건, 생성·수정 가능 |
| departments/{id} | name, code, active | 활성 사용자 |
| members/{id} | memberNo, name, status, updatedAt | 교회 관리자·목사·사역자 |
| documents/{id} | title, ownerUid, visibility, departmentId, deleted, version, updatedAt | 미삭제 문서 중 작성자, 공식 문서 사용자, 해당 부서원 또는 교회 관리자 |
| budgets/{id} | fiscalYear, departmentId, amount, updatedAt | 교회 관리자·재정 담당자 |
| expenses/{id} | requesterUid, budgetId, amount, status, updatedAt | 본인 신청 건 또는 교회 관리자·재정 담당자 |
| approvals/{id} | documentId, requesterUid, status, updatedAt | 서버 전용 |
| payments/{id} | expenseId, referenceNo, amount, paidAt | 서버 전용 |
| audit/{id} | actorUid, action, targetId, createdAt | 서버 전용 |

- 모든 웹 조회는 Firebase 인증 UID와 활성 access 문서를 요구한다. 역할은 CHURCH_ADMIN, PASTOR, MINISTER, FINANCE, MEMBER를 사용한다. 신규 가입이 관리자 권한을 부여하지 않는다. 부서 가입은 departmentIds에서 확인한다. 기존 교적 조회용 역할 캐시나 이메일로 권한을 추정하지 않는다.
- 신뢰하는 서버만 계정 소유권과 교회 소속을 확인하고 access를 관리한다. 탈퇴·권한 해제 시 active 또는 역할을 즉시 갱신한다. 실제 연동 전에는 access 문서를 만들지 않는다. 교적 메모, 미성년자 연락처, 계좌 정보, 문서 원본 등은 위 요약 문서에 포함하지 않는다.
- preferences의 home은 home, office, members, erp, approvals 중 하나다. updatedAt에는 serverTimestamp()가 필요하다. 임의 필드 추가와 삭제를 차단한다.
- 목록 조회는 권한에 맞는 조건을 명시한다. 예컨대 공식 문서는 deleted == false와 visibility == OFFICIAL, 부서 문서는 추가로 허용된 departmentId, 개인 지출은 requesterUid == 현재 UID를 조건으로 사용한다. [규칙은 조회 결과를 자동 필터링하지 않는다](https://firebase.google.com/docs/firestore/security/rules-query).
- [서버 SDK는 보안 규칙을 우회](https://firebase.google.com/docs/firestore/security/get-started)하므로 서버에 최소 IAM 권한을 부여하고 업무별 권한과 입력값을 검증해야 한다. CHAIR 그룹, can_view_document, can_act_on_line 및 지급 중복 검증은 기존 서버가 담당한다. 결재·지급을 Firestore로 이중 기록하지 않는다.

## 재검증

Node 24.12 이상과 Firebase CLI, Java가 설치된 환경에서 저장소 루트 기준으로 실행한다. 테스트는 demo-saenuree3와 고정된 로컬 에뮬레이터만 사용한다.

```powershell
npm.cmd ci --prefix frontend
firebase.cmd emulators:exec --only firestore --project demo-saenuree3 "npm.cmd --prefix frontend run test:firestore"
npm.cmd --prefix frontend test
npm.cmd --prefix frontend run build
```

규칙 변경 시 비활성 사용자, 타 교회, 권한 상승, 다른 부서, 지급·결재 직접 쓰기 차단을 검사한다. 배포 후 활성 규칙과 색인 상태를 다시 확인한다. 복구 시 이전에 검증한 규칙을 재적용하고 DB를 삭제하거나 접근을 전체 공개하지 않는다.
