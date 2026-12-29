# 새누리3교회 공통 Firestore

[Firebase 콘솔](https://console.firebase.google.com/project/saenuree3/firestore/databases/-default-/data) · [권한 규칙](../firestore.rules) · [색인](../firestore.indexes.json) · [테스트](../frontend/tests/firestore.rules.test.mjs)

## 적용 범위

`saenuree3`의 기본 데이터베이스는 서울(asia-northeast3)의 Firestore Native Standard다. 무료 사용 대상이며 삭제 보호를 켰다. Cloud Firestore 규칙과 색인만 배포했다. [호스트](../frontend/src/host/services.ts)가 웹 앱 하나에서 기본 DB 참조를 만든다. 플러그인은 DB 클라이언트나 인증 정보를 받지 않는다.

실제 생성한 문서는 `churches/saenuree3` 한 건이다. 이름은 새누리3교회, schemaVersion은 정수 1, timeZone은 Asia/Seoul, currency는 KRW다. [Firestore 데이터 모델](https://firebase.google.com/docs/firestore/data-model)에 따라 하위 컬렉션은 첫 문서가 저장될 때 나타난다. 빈 컬렉션을 표시할 목적으로 예시 계정이나 가상 재정 자료를 넣지 않는다.

## 회원가입과 로그인

호스트는 기존 Firebase 앱 하나에 이메일·비밀번호 인증과 Firestore를 연결한다. 회원가입 직후 자동 로그인하고 같은 탭에서 새로고침해도 세션을 유지한다. 로그아웃은 Firebase Auth 세션을 종료한다. 이메일은 인증에만 사용하며 access, users, members 문서를 자동으로 생성하지 않는다. 별도 ERP 앱의 계정이나 세션을 자동으로 공유하지 않는다.

1. [새누리3 웹 앱 설정](https://console.firebase.google.com/project/saenuree3/settings/general)에서 웹 설정을 확인하고 frontend/.env.example의 네 가지 Firebase 항목을 frontend/.env.local 또는 웹 빌드 환경에 지정한다. 로컬 파일은 커밋하지 않는다.
2. [로그인 제공업체](https://console.firebase.google.com/project/saenuree3/authentication/providers)에서 이메일/비밀번호 사용 상태를 확인한다. 설정 변경 후 Vite를 다시 시작하거나 새로 빌드한다.
3. /#signup과 /#login에서 가입·로그인할 수 있다. 웹 설정이 없거나 올바르지 않으면 공개 홈페이지를 유지하고 인증 양식을 사용하지 않는다. 기존 업무 API는 호출하지 않는다.

### 로컬 시험

Chrome과 Firebase CLI가 필요하다. 저장소 루트에서 다음 명령을 실행한다. Playwright는 frontend 개발 의존성에 포함된다.

```powershell
firebase.cmd emulators:exec --only auth --project demo-saenuree3 "npm.cmd --prefix frontend run test:auth"
```

직접 확인하려면 firebase.cmd emulators:start --only auth --project demo-saenuree3 명령을 실행한 뒤 별도 터미널에서 VITE_FIREBASE_AUTH_EMULATOR=true로 설정하고 npm.cmd --prefix frontend run dev를 실행한다. 이 모드는 로컬 개발 호스트의 127.0.0.1:19099만 사용하며 운영 Firestore를 초기화하지 않는다. 실제 비밀번호를 입력하지 않는다.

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
- 결재와 지급은 현재 중단되어 있다. 후속 개발에서 신뢰할 수 있는 서비스가 매 요청의 권한과 중복 처리를 검증해야 한다.

## 재검증

Node 24.12 이상과 Firebase CLI, Java가 설치된 환경에서 저장소 루트 기준으로 실행한다. 테스트는 demo-saenuree3와 고정된 로컬 에뮬레이터만 사용한다.

```powershell
npm.cmd ci --prefix frontend
firebase.cmd emulators:exec --only "auth,firestore" --project demo-saenuree3 "npm.cmd --prefix frontend run test:firebase"
npm.cmd --prefix frontend test
npm.cmd --prefix frontend run build
```

규칙 변경 시 비활성 사용자, 타 교회, 권한 상승, 다른 부서, 지급·결재 직접 쓰기 차단을 검사한다. 배포 후 활성 규칙과 색인 상태를 다시 확인한다. 복구 시 이전에 검증한 규칙을 재적용하고 DB를 삭제하거나 접근을 전체 공개하지 않는다.
