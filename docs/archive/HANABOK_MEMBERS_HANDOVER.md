# 하나복교적 첫 개발 지침

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

대상 `C:\projects\hanabok-members` · [전체 기획](HANABOK_PLAN.md) · [공통 구조](HANABOK_ARCHITECTURE.md) · [API 제안](HANABOK_API_CONTRACTS.md)

## 제품의 경계

가상 사용자로 실행하는 정적 웹 데모와 호스트에 넣을 React 패키지를 만든다. `saenuree3/frontend/src/features/members/MembersWorkspace.tsx`에서 검색, 상세, 가져오기 화면을 참고한다. 로그인과 Django 앱, DB 모델, 감사 이력, 교회별 정보는 호스트에 남는다. 실제 명부·연락처·가족관계, 계정 비밀값을 가져오지 않는다.

## 첫 개발 단위

1. [공통 타입](../../contracts/v1/ports.ts)의 `MembersPort`와 `LinkReviewPort`를 나누어 받는 `MyMemberPanel`, `LinkReviewPanel`을 만든다. [가상 예제](../../contracts/v1/demo.ts)의 `createMembersDemo()`를 한 번 생성하고 화면 간 공유한다.
2. ‘회원’에서 미연결 → 신청 → 대기 상태를 구현한다. 본인에게 교적 검색 결과와 기존 후보 이름을 보여 주지 않는다. ‘담당자’에서 접수한 신청의 사용자 번호 7과 교인 번호 42를 구분해 승인·반려한다. 가상 담당자용 `inspectAsManager`는 데모에만 둔다.
3. ‘회원’으로 돌아와 주소를 바꾼다. ‘담당자’ 재조회에서 같은 주소가 보이는지 확인한다. 이전 수정 시각으로 저장할 때는 작성 중인 값을 보존하고 최신 정보와 비교할 수 있게 한다. 생년월일은 읽기 전용으로 시작한다.
4. 미연결·대기·반려·재신청·승인·중복 제출·오래된 심사·권한 해제·네트워크 오류를 시험한다. 실제 서버의 개인정보 접근과 승인 권한은 [호스트 작업 1](HANABOK_HOST_HANDOVER.md)에서 검증한다.

두 번째 단계에서 관리자 목록·세대·목장·출석·교육·새가족 화면을 옮긴다. 가져오기의 직접 `fetch`와 CSRF 읽기를 호스트로 이전한다. 교적의 직분·그룹과 업무 권한을 분리한다. 운영 패키지에는 가상 역할 전환과 샘플 명부가 들어가지 않아야 한다.

## 첫 개발 요청문

> 현재 폴더를 하나복교적 React·TypeScript 제품으로 구성해 주세요. C:\projects\saenuree3\docs\HANABOK_PLAN.md와 HANABOK_ARCHITECTURE.md, HANABOK_MEMBERS_HANDOVER.md를 읽고, 해당 저장소의 contracts/v1을 참고해 회원 신청 → 담당자 심사 → 본인 주소 수정 시연을 구현해 주세요. 자체 Django·DB·로그인 없이 메모리 예제와 정적 데모를 사용하세요. 패키지 빌드와 데모 빌드를 분리하고 테스트 및 실행 방법을 남겨 주세요. 원본 저장소는 읽기 전용으로 사용하고 외부 배포는 하지 마세요.
