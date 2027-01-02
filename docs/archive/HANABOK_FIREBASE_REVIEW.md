# 하나복 Firebase 중심 통합 검토

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

2026-12-28 · 검토안 · 운영 변경 보류

현재 적용 범위는 [ADR-019](../DECISIONS.md)에 따른 단일 웹 앱 등록과 기능 패키지 연결이다. 아래 인증·데이터 전환은 향후 검토 사항이다.

목표는 한 번 로그인한 사용자가 홈페이지에서 세 제품을 열고, 교회별로 제품 버전을 독립 교체하는 것이다. 인증과 저장소 선택을 분리한다. 운영 데이터 이전, 유료 서비스 활성화, GitHub 반영과 배포는 이번 검토에 포함하지 않는다.

## 확인한 구현

| 제품과 검토 커밋 | 독립 실행 | 홈페이지 연결 시 필요한 작업 |
|---|---|---|
| Office ea29aec | demo/adapters/firebaseOfficeAdapter.ts가 Firestore에 원본을 분할 저장한다. 배포 패키지에서는 제외된다. | 문서 소유자·부서·공식 문서 권한, 버전 충돌, 원본 다운로드 및 결재 시점 사본을 서버에서 검증한다. |
| ERP d1979ee | adapters/README.md의 Firebase 앱은 서버 함수가 업무 규칙을 실행한다. firestore.rules는 브라우저 직접 접근을 차단한다. | 기존 결재선, 위원장 그룹, 지급 참조번호, 예산·감사 이력과 새 서버의 동작을 대조한다. |
| Members fe8ebfa | demo/adapters/firebase.ts는 시연용이다. 배포 패키지는 호스트가 주입한 API를 쓴다. | 조직도와 풍성한 삶 교육 이력 API가 호스트에 없다. 계정 연결 심사, 본인 정보와 목양 기록의 열람 범위도 구분한다. |

**우선 확인** Office 저장소의 firestore.rules 25행과 30행은 문서와 조각의 읽기·삭제를 무조건 허용한다. 실제 배포 규칙은 미확인이다. 해당 규칙을 운영 환경에 복사하지 않는다. [Firebase 보안 규칙 안내](https://firebase.google.com/docs/firestore/security/insecure-rules?hl=ko)

## 권장 구성

1. 홈페이지가 Firebase Authentication 로그인을 담당한다. Django가 [ID 토큰을 검증](https://firebase.google.com/docs/auth/admin/verify-id-tokens)하고 검증한 프로젝트와 UID를 기존 계정에 연결한다. 기존 로그인 재인증 또는 관리자의 확인을 거친다. 이메일 일치만으로 교적이나 권한을 연결하지 않는다. 기존 Django 세션과 CSRF 보호, CHAIR 그룹, 결재선 권한 검사를 유지한다.
2. 각 웹 패키지에 호스트가 인증된 API 어댑터를 주입한다. 제품별 버전·커밋·해시·지원 API를 products.json에 고정한다. 화면을 열 때만 불러오고 새 버전은 잠금 파일과 함께 검증한다. 데모 역할 전환과 가상 데이터는 운영 번들에서 제외한다.
3. 첫 시험에서는 교적·결재·재정 원본을 PostgreSQL에 유지한다. 한 업무의 쓰기 경로를 하나로 제한한다. 문서 원본은 기존 저장소를 유지한다. [Cloud Storage for Firebase](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024)는 무료 사용량 안에서도 Blaze 요금제 가입이 필요하다.
4. Django를 줄이는 후속 후보로 [Firebase SQL Connect](https://firebase.google.com/docs/sql-connect)를 별도로 비교한다. Cloud SQL for PostgreSQL과 GraphQL을 사용한다. 기존 PostgreSQL 연결 문자열만 교체하는 작업으로 끝나지 않는다. 전체 Firestore 이전은 [트랜잭션](https://firebase.google.com/docs/firestore/manage-data/transactions)과 서버 검증으로 기존 관계, 중복 방지, 보고서 합계를 재현할 수 있는지 먼저 시험한다.

## 운영 접근 없이 검증할 순서

- [Firebase 로컬 에뮬레이터](https://firebase.google.com/docs/emulator-suite)와 격리한 Django 테스트 DB에서 가상 교회 두 곳, 일반 회원·교적 담당자·위원장·재정 담당자 계정을 준비한다. 실제 운영 프로젝트 접근을 차단한다.
- 세 제품의 로그인 공유, 로그아웃과 계정 변경 시 캐시 삭제, 만료 토큰과 다른 교회 접근 거부를 확인한다. 교적 신청 자기 승인과 중복 연결을 차단한다.
- 타인의 문서와 하위 조각 읽기·삭제를 거부하고 DOCX 저장·재열람, 동시 편집 충돌, 결재 후 원본 변경과 결재 사본 불변을 검증한다.
- 30만 원 결의에 10만 원을 지급하고 같은 참조번호의 동시 재시도 후 잔액이 20만 원인지 확인한다. 잔액 지급 후 원장·예산·감사 합계를 대조한다.
- 기존 세션 방식으로 되돌리는 연습, 백업 복원 시험, 예상 사용량별 요금과 운영 권한 검토를 마친 뒤 전환 범위를 결정한다. 실제 데이터 쓰기 전환은 별도 승인 후 진행한다.
