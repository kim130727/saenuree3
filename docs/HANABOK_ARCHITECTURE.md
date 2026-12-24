# 하나복 공통 아키텍처와 시작 순서

[기획안](HANABOK_PLAN.md) · [API 현재와 제안](HANABOK_API_CONTRACTS.md) · [버전 정책](HANABOK_VERSION_POLICY.md)

## 저장소별 작업표

| 작업 폴더 | 먼저 읽을 지침 | 첫 화면 또는 API | 적용할 공통 타입 |
|---|---|---|---|
| `C:\projects\saenuree3` | [호스트](HANABOK_HOST_HANDOVER.md) | 연결 심사와 본인 조회, 재정 담당자 지급 목록 | 각 제품 인터페이스를 구현하는 Django API 연결 코드 |
| `C:\projects\hanabok-members` | [교적](HANABOK_MEMBERS_HANDOVER.md) | 내 교적, 연결 신청 검토 | `MembersPort`, `LinkReviewPort` |
| `C:\projects\hanabok-erp` | [전자결재 & ERP](HANABOK_ERP_HANDOVER.md) | 지급 대기함, 지출결의 작성 | `PaymentsPort` 및 후속 결재 인터페이스 |
| `C:\projects\hanabok-office` | [오피스](HANABOK_OFFICE_HANDOVER.md) | DOCX 파일 열기, 편집, 저장 | `OfficeFilePort` |

## 실행 경로

```mermaid
flowchart TB
    subgraph demo["독립 개발 · 제품마다 별도 Cloudflare 정적 미리보기"]
      Preview["가상 사용자와 시연 화면"] --> Component["제품 React 컴포넌트"]
      Component --> Fake["메모리 예제 · 새로고침 시 초기화"]
    end
    Component -. "화면과 타입만 패키징" .-> UI
    subgraph host["교회별 설치 · saenuree3"]
      UI["통합 React 앱과 제품 패키지"] --> Adapter["호스트 어댑터 · 쿠키와 CSRF"]
      Adapter --> Worker["기존 Cloudflare Worker"]
      Worker --> Backend["Django · 인증, 권한, 업무 규칙, 감사"]
      Backend --> DB[("통합 DB")]
      Backend --> Storage["파일 저장소"]
    end
    Editor["Windows 앱 · 공통 편집기"] --> Local["사용자가 선택한 로컬 파일"]
```

독립 데모에는 Django, DB, 운영 인증, 실제 결제나 송금 연결을 두지 않는다. 데모와 운영 앱은 같은 제품 컴포넌트를 각각 다른 구현체로 실행한다. 데스크톱은 편집기 코드를 웹과 공유하며 Windows 빌드와 설치 검증을 별도로 진행한다.

## 각 제품의 첫 디렉터리 구성

```text
src/
  index.ts           외부에 제공할 컴포넌트와 타입
  components/        실제 화면
  contracts/         버전 고정한 인터페이스
demo/
  main.tsx           가상 사용자·역할·시나리오 선택
  adapters/          메모리 예제
tests/               성공·실패·중복·권한 화면 검사
desktop/             Office에만 추가
```

1. [ports.ts](../contracts/v1/ports.ts)와 [demo.ts](../contracts/v1/demo.ts)를 각각 `src/contracts/ports.ts`와 `demo/adapters/demo.ts`로 복사하고 예제의 타입 import를 `../../src/contracts/ports`로 맞춘다. 필요한 인터페이스와 예제만 선별해도 된다. 각 저장소에 원본 버전과 파일 해시를 기록한다. 제품이 빌드 중 상위 폴더나 다른 저장소를 참조하지 않게 한다.
2. `HostContext`는 표시용 최소 정보다. 화면은 필요한 기능을 props나 React Context로 받는다. 화면 내부에서 호스트 쿠키, URL, `workspaceApi` 또는 다른 제품의 내부 코드를 가져오지 않는다. 로그인 계정이 바뀌면 이전 계정의 상태와 요청을 정리한다.
3. `demo/main.tsx`에서만 메모리 예제와 가상 역할을 연결한다. 역할을 바꾸어도 같은 데모 인스턴스를 유지해야 신청한 내용이 담당자에게 보인다. 초기화 버튼은 새 인스턴스를 만든다.
4. 제품의 `src/index.ts`는 화면, 필요한 타입 및 스타일만 내보낸다. React와 React DOM은 호스트와 공유하는 peer dependency로 선언한다. 스타일은 패키지에서 빌드하고 제품 루트 범위로 제한한다. 앱 전체의 글꼴·색상·버튼 스타일을 덮어쓰지 않는다.
5. Cloudflare 프로젝트마다 데모 빌드 명령 `npm run build:demo`와 출력 폴더 `dist-demo`를 사용할 것을 제안한다. 운영 Worker 라우팅과 비밀값을 복사하지 않는다. 개발자 도구에서 실제 API, 쿠키, 파일 업로드 요청이 없는지 확인한다. 먼저 로컬에서 검증하고 배포는 별도 승인 후 진행한다.

## 화면 연결 예시

아래 코드는 첫 컴포넌트를 설계할 때의 사용 예다. 실제 패키지에서 컴포넌트를 구현한 뒤 사용할 수 있다.

```tsx
const demo = createMembersDemo()
const memberView = <MyMemberPanel api={demo.mine} />
const reviewView = <LinkReviewPanel api={demo.review} />

// 호스트에서는 로그인 세션에 연결된 구현체를 전달한다.
const integratedView = <MyMemberPanel api={membersApi} />
```

운영 호스트의 `frontend/src/api/client.ts`가 요청을 담당한다. `frontend/src/App.tsx`에서 기능별 지연 로딩을 유지한다. 서버가 401을 반환하면 재인증하고, 403은 접근 제한, 409는 최신 상태 확인으로 처리한다. 연결 실패 시 가상 성공 응답으로 전환하지 않는다.

## 공통 규격을 바꾸는 방법

호스트가 `contracts/v1/`을 관리한다. 제품에서 새 기능이 필요하면 입력·출력·권한·예외와 가상 테스트를 먼저 제안한다. 이후 호스트의 실제 동작과 계약 테스트를 맞춘 다음 제품이 해당 파일을 갱신한다. 첫 단계에서는 별도 공통 저장소를 만들지 않는다. [버전 정책](HANABOK_VERSION_POLICY.md)에서 호환성 검증 순서를 확인한다.
