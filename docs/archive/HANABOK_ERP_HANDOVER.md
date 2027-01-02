# 하나복전자결재 & ERP 첫 개발 지침

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

대상 `C:\projects\hanabok-erp` · [전체 기획](HANABOK_PLAN.md) · [공통 구조](HANABOK_ARCHITECTURE.md) · [API 제안](HANABOK_API_CONTRACTS.md)

## 제품의 경계

전자결재와 ERP 화면을 한 React 패키지로 개발한다. 기존 `saenuree3/frontend/src/features/erp/ErpWorkspace.tsx`의 지출 목록과 지급 확인 흐름을 참고한다. `backend/templates/approvals/`는 UX와 URL 호환성 확인에 사용한다. 결재 원본, 첨부, 예산 예약, 지급 트랜잭션, 교인 참조와 Django 템플릿의 실제 운영은 호스트가 맡는다.

## 첫 개발 단위

1. `PaymentQueue`에 [PaymentsPort](../../contracts/v1/ports.ts)를 주입한다. [createPaymentsDemo()](../../contracts/v1/demo.ts)로 최종 승인된 가상 지출 31번과 결재 문서 77번을 시연한다. 두 ID는 서로 다르다.
2. 대기함 상단은 건수와 전체 잔액, 행은 부서·제목·결재번호·승인액·지급액·잔액·상태를 표시한다. 일부 지급 10만 원 후 남은 20만 원을 대기함에 유지한다. 전액 확인 후에는 합계와 목록을 다시 읽는다.
3. 지급 확인 창에서 남은 금액과 이번 지급액을 대조한다. 0원·음수·초과액을 거부하고 요청 중 재클릭을 막는다. 동일 지급 재시도에는 같은 참조번호를 사용한다. 처리 여부를 모를 때는 내역 확인 전 자동 재시도하지 않는다.
4. 현재 메모리 예제는 승인 이후부터 시작한다. 다음 단계에서 작성·협의·순차 결재·반려·회수 시나리오용 가상 어댑터를 추가한다. ‘새 지출결의서’와 ERP 지출 신청에서 동일한 폼을 사용한다. 일반 결재 본문에서 금액을 추출하지 않는다.
5. `approvers`와 `approver_ids`를 호출 경로별로 구분한다. 결재 원문과 첨부 열람은 호스트가 허용할 때만 제공한다. 지급일·수단·증빙, 승인일 필터, 집행 내역은 호스트와 응답 규격을 맞춘 후 추가한다.

**인수 기준**  30만 원 → 부분 지급 10만 원 → 잔액 20만 원 → 지급 완료를 시연한다. 권한 없음, 빈 목록, 지연, 중복 참조번호와 초과액의 실패 상태를 검사한다. 실제 동시 지급과 중복 결재 방지는 [호스트 작업 2](HANABOK_HOST_HANDOVER.md)에서 검증한다.

## 첫 개발 요청문

> 현재 폴더를 하나복전자결재 & ERP React·TypeScript 제품으로 구성해 주세요. C:\projects\saenuree3\docs\HANABOK_PLAN.md와 HANABOK_ARCHITECTURE.md, HANABOK_ERP_HANDOVER.md를 읽고 contracts/v1의 PaymentsPort와 가상 예제로 지급 대기함부터 구현해 주세요. Django·DB·실제 송금 없이 부분 지급과 오류 처리를 시연하세요. 패키지 빌드와 정적 데모 빌드를 분리하고 테스트 및 실행 방법을 남겨 주세요. 원본 저장소는 읽기 전용으로 사용하고 외부 배포는 하지 마세요.
