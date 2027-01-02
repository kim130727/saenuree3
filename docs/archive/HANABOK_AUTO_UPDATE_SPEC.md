# 하나복 통합 자동 업데이트 및 버전 관리 시스템 개발 명세서 v1.2

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

- 상태: 7단계 관리자 업데이트 현황 화면, 원격 전환 점검 도구 및 Firebase 호스트 포트 로컬 구현·검증 완료
- 작성일: 2026-12-29
- 대상: saenuree3, hanabok-office, hanabok-erp, hanabok-members
- 개발 방식: 독립 제품 개발 + 중앙 통합 검증 + 관리자 승인 기반 운영 배포
- 자동화 도구: GitHub Actions, GitHub Releases, GitHub REST API
- 원칙: 기존 패키지 방식 유지, 무료 표준 러너 우선, 운영 데이터 보호

## 1. 개발 배경 및 목적

하나복은 Office(문서 편집), ERP(재정·전자결재), Members(교적)를 각각 독립 저장소에서 개발하고, 새누리3교회 통합 플랫폼(saenuree3)에서 연결하여 사용하는 구조이다.

현재 제품별 개발 후 호스트의 패키지를 수동으로 재생성·설치·검증하는 작업이 필요할 수 있다. 본 시스템은 제품 출시부터 호스트 업데이트 후보 생성, 호환성 검증, 승인 및 배포까지 반복 작업을 자동화한다.

### 1.1 목표

1. 세 제품의 독립적인 개발 및 자체 배포를 유지한다.
2. 제품 변경을 자동 감지하고 검증된 패키지를 생성한다.
3. 새누리3에 신규 제품 패키지가 자동으로 반영된 업데이트 PR을 생성한다.
4. 버전, 소스 커밋, 패키지 해시, 공통 계약 및 설치 조합을 추적한다.
5. 검증 실패 시 운영 버전을 변경하지 않는다.
6. 교회별 데이터와 권한을 보존하며 추후 여러 교회로 확장할 수 있도록 설계한다.
7. 정상적인 반복 작업에서 AI API 또는 별도 자동화 서버가 필요하지 않도록 한다.

### 1.2 범위 제외

- 제품 저장소의 강제 통합, 소스 코드 복제, 모노레포 전환
- 무검증 main 직접 덮어쓰기, 운영 DB 자동 마이그레이션 및 데이터 삭제
- 운영 배포의 무조건 자동 승인, 타 교회 운영 환경 일괄 강제 갱신
- Office Windows 앱의 자동 업데이트 (향후 별도 설치판 서명·검증·배포 규격)
- 유료 패키지 레지스트리 및 외부 CI 서비스 도입

## 2. 현재 구조와 확인된 사실

2026-12-29 로컬 소스와 GitHub main 커밋을 대조했다. 19절에 조사 결과를 기록했다. 실제 배포 설정 전체와 기존 Actions 실행 상태는 아직 검증하지 않았다.

| 저장소 | 제품 패키지 | 호스트 고정 버전 | 역할 |
|---|---|---|---|
| kim130727/hanabok-office | @hanabok/office | 0.1.0 | 문서 편집기 |
| kim130727/hanabok-erp | @hanabok/erp | 0.1.0 | 전자결재·ERP UI |
| kim130727/hanabok-members | @hanabok/members | 0.1.0 | 교적관리 UI |
| kim130727/saenuree3 | church-workspace-frontend | 0.1.0 (프런트엔드) | 통합 호스트 |

네 저장소 모두 공개 저장소로 확인되었다. 웹 패키지의 공통 데이터 연동 대상은 호스트의 Firebase 앱과 기본 Firestore다. 기존 앱 서버와 Worker의 전달 경로를 제거했다. 공개 홈과 Firebase 이메일 인증을 제공하며 문서 저장·결재는 중단한다. 이 명세는 웹 패키지 업데이트를 다루며 운영 앱의 데이터 이관을 포함하지 않는다.

### 2.1 기존 패키지 연결 방식

호스트의 frontend/package.json에는 아래 파일 기반 의존성이 선언되어 있다.

```json
{
  "@hanabok/office": "file:vendor/hanabok-office-0.1.0.tgz",
  "@hanabok/erp": "file:vendor/hanabok-erp-0.1.0.tgz",
  "@hanabok/members": "file:vendor/hanabok-members-0.1.0.tgz"
}
```

- frontend/vendor/: 검증된 압축 패키지
- frontend/package.json, frontend/package-lock.json: 설치 경로 및 잠금 정보
- products.json: 제품별 package, version, repository, source, api, sha256, commit
- contracts/v1/: 공통 계약과 가상 예제
- docs/HANABOK_VERSION_POLICY.md: 버전·검증·복구 정책
- scripts/hanabok/check_hanabok_ci.py: 패키지 설치 확인, 웹 테스트, Firestore 규칙 검사와 빌드

products.json의 ERP 키는 approval-erp이며, 별도의 members 필드를 호환 교적 버전으로 사용한다. 기존 키와 의미를 보존해야 한다.

## 3. 전체 시스템 아키텍처

```mermaid
flowchart TD
    O[hanabok-office] --> P[제품별 CI]
    E[hanabok-erp] --> P
    M[hanabok-members] --> P
    P --> Q{테스트 및 빌드 성공?}
    Q -- 실패 --> F[보고 및 중단]
    Q -- 성공 --> R[버전 태그와 Release 패키지]
    R --> N[repository_dispatch 변경 알림]
    R --> S[호스트 정기 Release 확인]
    N --> H[saenuree3 업데이트 후보]
    S --> H
    H --> V[해시 및 계약 검사와 패키지 설치]
    V --> T[통합 테스트와 빌드]
    T -- 실패 --> F
    T -- 성공 --> PR[자동 업데이트 PR]
    PR --> A[검토 및 병합]
    A --> D[운영 배포 별도 승인]
    D --> U[운영 서비스와 버전 기록]
```

### 3.1 책임 분리

| 기능 | 제품 저장소 3개 | saenuree3 |
|---|---|---|
| 제품 기능 개발 | 각각 담당 | 호스트 어댑터·통합 UI |
| 제품 자체 테스트·빌드 | 담당 | 소비 패키지 확인 |
| 제품 버전·Release 발행 | 담당 | 호환 조합 관리 |
| 업데이트 이벤트 전송 | 담당 | 수신·중복 제거·재확인 |
| 패키지 설치 및 통합 검증 | — | 담당 |
| API 계약의 기준 | 검증된 사본 사용 | contracts/v1 원본 관리 |
| 운영 인증·권한·DB·배포 | 독립 데모와 분리 | 담당 |
| 운영 승인·복구 | 제품 문제 지원 | 담당 |

## 4. 제품별 자동화 요구사항

### 4.1 공통 기능

| ID | 요구사항 | 우선순위 |
|---|---|---|
| PRD-001 | PR 및 main push 시 npm ci, 자체 테스트 및 패키지 빌드 실행 | P0 |
| PRD-002 | main의 검증된 커밋에 버전 태그(vX.Y.Z)를 부여하여 출시 | P0 |
| PRD-003 | package.json 버전과 태그가 일치해야 출시 가능 | P0 |
| PRD-004 | npm pack --dry-run으로 패키지 구성 확인 후 npm pack 실행 | P0 |
| PRD-005 | 패키지 SHA-256, 소스 커밋, API 계약 버전 기록 | P0 |
| PRD-006 | 패키지와 기계 판독용 release-manifest.json을 GitHub Release에 게시 | P0 |
| PRD-007 | Release 게시에 성공한 경우에만 호스트에 변경 이벤트 전달 | P0 |
| PRD-008 | 같은 버전의 자산 교체 또는 다른 커밋 재발행을 방지 | P0 |
| PRD-009 | 실패 시 Release 발행·호스트 통지를 중단하고 로그 남김 | P0 |
| PRD-010 | 검증된 개발용 미리보기는 운영 출시와 분리 | P1 |

출시 자동화와 main push 테스트를 분리한다. 모든 커밋을 곧바로 운영 버전으로 출시하지 않는다. 개발자는 안정된 변경을 버전 증가 및 태그로 확정하면 이후 과정은 자동화된다. 향후 자동 버전 제안/Release PR 도입은 P1로 검토한다.

### 4.2 제품별 검증

| 제품 | 최소 실행 명령 | 추가 필수 검증 영역 |
|---|---|---|
| Office | npm ci, npm test, npm run build, npm pack | 문서 열기·편집·저장, exports·WASM/폰트/스타일 경로, 데모 배제 |
| ERP | npm ci, npm test, npm run build, npm pack | 지출결의·결재 상태, 권한, 타입·스타일, 가상 데이터 격리 |
| Members | npm ci, npm test, npm run build, npm pack | 교적 조회·연결·권한, 개인정보 접근 제한, 타입·스타일 |

기존 제품 package.json 명령을 기준으로 하되 각 작업 시점에 변경 여부를 재확인한다. Office의 Windows 오라클/설치판 검증은 웹 패키지 출시와 별도로 관리하고, ERP의 Firebase Functions·Firestore 변경은 UI 패키지 업데이트로 자동 배포하지 않는다.

### 4.3 패키징 규칙

- 제품 패키지에는 dist, 타입 선언, 필수 스타일 및 자산, 라이선스 등 배포에 필요한 파일만 포함한다.
- 실제 교적·재정 데이터, 시크릿, 데모 역할 전환 화면, 운영 설정은 포함하지 않는다.
- React/React DOM의 peer dependency 및 외부 export 계약을 보존한다.
- 제품별 lockfile을 이용해 재현 가능하게 빌드한다.
- 릴리스 자산은 버전과 함께 고정하고, 무결성 불일치 시 수동 조사 대상으로 전환한다.

## 5. 공통 버전 규격

### 5.1 버전 정책

Semantic Versioning을 이용한다.

| 유형 | 예시 | 의미 |
|---|---|---|
| PATCH | 0.1.0 → 0.1.1 | 호환 가능한 수정 |
| MINOR | 0.1.1 → 0.2.0 | 기능 추가 또는 0.x 호환성 파괴 가능 변경 |
| MAJOR | 1.2.0 → 2.0.0 | 1.0 이후 호환성이 깨지는 변경 |

0.x의 미성숙 제품에는 minor 증가도 호환성 검토를 적용한다. 버전이 상승해도 API/데이터 계약 검증 없이 호환성을 가정하지 않는다. 태그는 package.json 버전 앞에 소문자 v 하나를 붙인다. 기존 0.1.0은 보존한다. 첫 호환 수정은 0.1.1, 호환성이 깨지면 0.2.0과 이관 지침을 준비한다. 실제 변경 범위는 제품별로 검토한다.

### 5.2 Release manifest 규격

다음은 새 제품 Release에 포함할 형식의 예시이며 실제 출시 데이터가 아니다.

```json
{
  "schemaVersion": 1,
  "product": "office",
  "repository": "kim130727/hanabok-office",
  "package": "@hanabok/office",
  "version": "0.2.0",
  "tag": "v0.2.0",
  "commit": "<40-character-git-commit>",
  "api": "v1",
  "asset": "hanabok-office-0.2.0.tgz",
  "sha256": "<64-character-sha256>",
  "contractHash": "<64-character-sha256>",
  "requiresHost": {
    "contract": "v1"
  }
}
```

- 제품 ID는 office, erp, members의 허용 목록만 사용한다.
- erp ID는 호스트 products.json의 approval-erp 키로 명시적으로 매핑한다.
- contractHash는 필요한 계약 파일의 경로와 바이트를 고정 순서로 해시하는 공통 규격으로 정의한다. 19.2절의 경로, 순서, 정규화 방법을 적용한다.
- 소스 커밋은 태그가 가리키는 실제 커밋과 대조한다.
- SHA-256은 다운로드한 패키지의 해시와 대조한다. 해시 일치만으로 배포자의 신뢰성을 증명하는 것은 아니므로 게시 출처·태그·권한도 확인한다.
- 기존 products.json 스키마는 유지한다. 추가 필드는 기존 테스트와 소비자 호환성을 확인하고 도입한다.

## 6. 저장소 간 이벤트 및 인증 설계

### 6.1 기본 방식

GitHub REST API의 repository_dispatch를 사용하여 제품 Release가 게시된 직후 saenuree3 워크플로를 시작한다.

이벤트 이름: hanabok_product_released

```json
{
  "event_type": "hanabok_product_released",
  "client_payload": {
    "product": "office",
    "tag": "v0.2.0",
    "repository": "kim130727/hanabok-office"
  }
}
```

이벤트는 업데이트를 확인하라는 신호로만 사용한다. 이벤트 자체의 패키지 URL, 해시 및 셸 명령 등을 신뢰하지 않는다. 호스트가 승인된 저장소 목록에 대해 GitHub API로 Release 메타데이터를 다시 조회한다.

### 6.2 권한 및 시크릿

- 기본 권장: 호스트 저장소에만 접근 가능한 최소 권한 GitHub App installation token을 사용하고 필요시에만 단기 토큰을 발급한다.
- 초기 대안: saenuree3만 대상으로 제한된 fine-grained PAT를 Actions Secret에 보관하고 만료·교체 절차를 기록한다. repository_dispatch에는 대상 저장소의 Contents: write 권한이 필요하다.
- 각 제품의 기본 GITHUB_TOKEN이 다른 저장소 권한을 자동으로 갖는다고 가정하지 않는다.
- PR 생성·검증 이벤트가 실제로 후속 CI를 실행하는지 검증한다. GITHUB_TOKEN에 의한 자동 PR의 이벤트 제한을 피하려면 권한을 제한한 GitHub App을 사용하거나 적절한 검증 실행 경로를 명시한다.
- 신뢰하지 않는 외부 PR에 시크릿을 전달하거나, pull_request_target에서 외부 PR 코드를 실행하지 않는다.
- 토큰, API 키, 운영 데이터는 출력 로그·아티팩트에 포함하지 않는다.
- 외부 기여자의 PR 검증은 읽기 전용 권한을 기본으로 하고 게시·배포는 신뢰된 태그 및 승인된 실행에서만 허용한다.

### 6.3 복구용 확인

- 호스트에서 하루 1회 안정 Release를 재조회하고 누락된 업데이트가 있으면 후보를 만든다.
- workflow_dispatch로 특정 제품 및 태그를 수동 재검사할 수 있다.
- 제품 알림 발송 실패가 Release 자체를 취소하거나 반복 발행하게 해서는 안 된다.

## 7. 호스트 자동 업데이트 요구사항

| ID | 요구사항 | 우선순위 |
|---|---|---|
| HUB-001 | release 알림, 정기 확인, 수동 실행을 하나의 처리 코드로 통합 | P0 |
| HUB-002 | 제품 ID·저장소·태그·패키지명 허용 목록 검증 | P0 |
| HUB-003 | 안정 Release 조회, 태그 및 manifest 일치 확인 | P0 |
| HUB-004 | SHA-256·계약 검증 및 패키지 내부 이름/버전 확인 | P0 |
| HUB-005 | 현재 products.json과 비교해 중복·다운그레이드 차단 | P0 |
| HUB-006 | 업데이트 작업을 직렬화하고 기반 브랜치 최신 상태 재확인 | P0 |
| HUB-007 | vendor 파일과 package.json, package-lock.json, products.json 일괄 갱신 | P0 |
| HUB-008 | 호스트 API 계약·Firestore 권한 검사·프런트엔드 테스트·빌드 실행 | P0 |
| HUB-009 | 성공 시 버전 변경 및 검증 결과를 포함한 PR 자동 생성 | P0 |
| HUB-010 | 실패 시 main·운영 환경 변경 금지 및 오류 기록 | P0 |
| HUB-011 | PR 병합 직전 최신 main 기준 필수 통합 검증 다시 실행 | P0 |
| HUB-012 | 운영 배포는 별도 명시적 승인으로 제한 | P0 |
| HUB-013 | 이전 패키지 조합, 배포 커밋을 이용한 복구 | P0 |
| HUB-014 | 제품별 상태·최근 실행·배포 버전 조회 | P1 |
| HUB-015 | 다수 교회별 설치 조합 및 호환성 확인 | P2 |

### 7.1 처리 상세

1. GitHub Release 조회 및 입력 필드 검증.
2. 이미 설치된 버전·커밋·해시 비교. 모두 일치하면 종료(no-op).
3. 동일 버전인데 해시 또는 커밋이 다른 경우 무결성 충돌로 중단.
4. 현재 호스트보다 낮은 버전은 자동 설치하지 않음. 명시적 복구는 별도 경로.
5. 임시 작업 디렉터리에서 자산을 내려받아 해시·manifest·패키지 파일 목록 검사.
6. 허용된 제품의 신규 tgz를 frontend/vendor/에 배치하고 frontend에서 npm install ./vendor/<파일명>.tgz 실행. npm ci로 잠금 파일 재현성 확인.
7. products.json의 버전/커밋/sha256/api를 실제 설치 정보로 갱신. Members 갱신 시 approval-erp.members 호환 버전도 통합 검증 결과에 맞춰 관리.
8. 참조가 제거된 이전 tgz는 현재 작업 트리에서 정리할 수 있으나 이전 커밋/Release 복구 가능성을 보존한다. Git 이력과 저장소 용량 증가 위험을 모니터링한다.
9. 통합 검증 성공 시 후보 PR 생성. 실패 시 원인, 제품, 태그, 워크플로 실행 링크를 기록한다.
10. PR 검증과 최신 main 기준 검증 통과 후 승인자가 병합한다. 운영에는 아직 배포하지 않는다.

### 7.2 중복 및 동시 업데이트

- 초기에는 업데이트 워크플로를 호스트 단위로 직렬화한다(concurrency 그룹).
- 알림 유실·대기 실행 취소 가능성에 대비해 각 실행에서 승인된 모든 제품의 최신 안정 Release를 재조회하고, 정기 재확인을 운영한다.
- 기존 동일 후보 PR이 있으면 새 PR을 무한 생성하지 않고 갱신하거나 명시적으로 대체한다.
- 서로 다른 제품 PR의 잠금 파일 충돌을 방지하기 위해 초기에는 한 번에 하나의 통합 업데이트 후보만 유지한다.
- 최신 main이 변하면 재기반 및 테스트 후 병합한다. 강제 push로 사용자의 변경을 덮어쓰지 않는다.

## 8. 통합 검증 엔진

### 8.1 검사 항목

| ID | 검사 | 합격 기준 |
|---|---|---|
| VAL-001 | 패키지 무결성 | Release SHA-256, products.json, 설치 패키지가 대응 |
| VAL-002 | 버전·태그·commit | 세 값이 manifest와 일치 |
| VAL-003 | API Contract | 기존 contracts/v1 소비자와 호환 |
| VAL-004 | Firebase 앱 격리 | 호스트 단일 앱과 기본 DB, 제품별 직접 SDK 의존 금지 검사 통과 |
| VAL-005 | 프런트엔드 계약 및 단위 테스트 | npm test 통과 |
| VAL-006 | 운영 빌드 | npm run build 성공 |
| VAL-007 | 실제 제품 로드 | 외부 패키지가 로드되고 기존 fallback이 문제를 숨기지 않음 |
| VAL-008 | React·스타일·동적 자산 | 중복 로딩, 주요 스타일 충돌, 자산 누락 없음 |
| VAL-009 | 권한 및 연결 | 비인가 요청 차단, 사용자 전환·교적 연결·전자결재 권한 보존 |
| VAL-010 | 통합 업무 시나리오 | 전자결재→ERP 지급대기, 교적 조회 및 문서 편집 등 기존 지원 흐름 정상 |
| VAL-011 | Firestore 규칙 | 로컬 에뮬레이터에서 교회·부서·역할 경계, 비활성 계정 및 결재·지급 직접 쓰기 차단 |
| VAL-012 | 변경 범위 | 제품 목록, npm 의존성·잠금 파일과 신규 tgz만 반영한다. 운영 데이터와 보안 규칙은 배포하지 않는다 |

### 8.2 CI 실행 환경

제품 업데이트는 Node 24, Java 21, Firebase CLI와 독립 Python 검증 도구로 실행한다. Django, SQL 서비스, 운영 계정은 필요하지 않다. 기존 업무 화면은 타입 검사를 유지하며 공개 앱에 포함하지 않는다.

```bash
python -m pip install -r scripts/hanabok/requirements.txt
python -m unittest discover -s tests/hanabok -v
python scripts/hanabok/check_hanabok_ci.py
```

검사 전용 복제본에서 실행한다. npm ci로 설치하고 제품별 버전·경로·해시를 확인한다. 웹 단위 테스트 후 demo-saenuree3에서 Chrome으로 가입·로그인·로그아웃을 검증하고 가상 데이터로 권한 규칙을 검사한다. 인증은 127.0.0.1:19099, Firestore는 127.0.0.1:19173을 사용한다. 검사 실패 또는 에뮬레이터 시작 실패 시 PR을 만들지 않는다. 운영 Firebase 프로젝트에 대한 인증이나 배포는 수행하지 않는다.

## 9. 배포 및 롤백

### 9.1 상태 모델

```text
DETECTED -> VERIFIED_ASSET -> CANDIDATE -> TESTING -> PR_READY
                                              |           |
                                              v           v
                                            FAILED      APPROVED
                                                          |
                                                          v
                                                        MERGED
                                                          |
                                                 운영 배포 별도 승인
                                                          |
                                                          v
                                                      DEPLOYED
```

이미 적용된 버전은 SKIPPED, 충돌·불일치는 BLOCKED, 배포 실패는 DEPLOY_FAILED로 기록한다.

### 9.2 운영 배포 원칙

- main 병합과 실제 운영 배포 권한을 분리한다.
- GitHub Actions 수동 실행 또는 보호된 배포 환경 등 실제 요금제에서 지원·검증된 승인 절차를 선택한다.
- Cloudflare Workers와 과거 호스팅의 Git 연동 상태를 확인한다. main 자동 배포가 이미 설정되어 있다면, 운영 승인 정책과 충돌하지 않도록 먼저 배포 트리거를 조사하고 승인된 배포 경로로 별도 조정한다. 설정 변경은 사용자 승인 후 진행한다.
- UI 패키지 업데이트가 운영 DB 스키마 변경으로 이어지지 않도록 한다.
- Firebase 연동 변경이 필요할 경우 별도 호환성 PR, 데이터 이관 테스트 및 운영 승인 절차를 거친다.
- GitHub Actions는 배포 명령을 실행할 수 있지만 실제 기존 호스팅 구조와 비밀값은 작업 시작 시 확인한다.

### 9.3 복구 절차

1. 운영 배포 직전 호스트 커밋, products.json, 잠금 파일, 세 패키지 해시, 배포 식별자를 기록한다.
2. 문제가 발생하면 직전 검증된 호스트 커밋/빌드 조합으로 돌아가는 복구 후보를 만든다.
3. 이전 제품 조합을 별도 환경에서 재검증하고 승인 후 재배포한다.
4. DB 변경이 별도로 있었다면 구버전 코드 호환 여부를 먼저 판단한다.
5. 운영 DB를 자동으로 이전 상태로 복원하거나 삭제하지 않는다.
6. 발생 원인, 실패 버전, 복구 대상, 수행자 및 검증 결과를 기록한다.

복구 시간 목표: UI 패키지 변경에 한해 이전 빌드 및 배포 경로가 준비된 경우 30분 이내 복구를 목표로 하되 실제 리허설 결과로 조정한다.

## 10. GitHub Actions 파일 구성 제안

아래는 단계별 목표 구조다. 현재 구현 범위는 19절에서 확인한다. 기존 워크플로가 있다면 중복 작성하지 않고 확장한다.

### 10.1 제품 저장소 (세 저장소 공통)

```text
.github/workflows/
  ci.yml                      # PR 및 main push 검사
  release.yml                 # 버전 태그 검사, 패키징·Release·알림
scripts/automation/
  create-release-manifest.*   # 패키지 메타데이터와 해시 생성
```

단계: CI 성공 → 태그 출시 → 패키지 생성 → manifest 생성 → Release 게시 → 호스트 알림.
최초에는 동일한 규격의 워크플로를 세 제품에 적용하고, 중복이 커지면 버전 고정된 재사용 워크플로로 분리한다. 공통 자동화 저장소를 지금 별도로 만들 필요는 없다.

### 10.2 saenuree3

```text
.github/workflows/
  hanabok-sync.yml            # dispatch, schedule, 수동 실행
  hanabok-integration.yml     # 후보 PR 검증과 병합 전 검사
  hanabok-deploy.yml          # 운영 승인 후 배포 (설정 확인 후)
scripts/hanabok/
  sync-products.*             # Release 조회 및 패키지 교체
  verify-release.*            # manifest·해시·버전 검증
  report-update.*             # 변경 및 검증 결과 출력
  check_hanabok_ci.*          # 크로스플랫폼 통합 테스트 (기존 검사 재사용)
docs/
  HANABOK_AUTO_UPDATE_SPEC.md # 본 명세의 채택본
  HANABOK_VERSION_POLICY.md   # 기존 정책 보완
  DECISIONS.md                # ADR 추가
products.json                # 기존 manifest 유지
frontend/vendor/             # 기존 패키지 보관 방식 유지
```

### 10.3 워크플로 뼈대 예시 (완성 코드 아님)

```yaml
name: Hanabok package synchronization
on:
  repository_dispatch:
    types: [hanabok_product_released]
  schedule:
    - cron: '17 1 * * *'
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: hanabok-package-sync
  cancel-in-progress: false
```

실제 jobs에는 안전한 입력 검증, 체크아웃, 임시 환경 다운로드, 테스트, PR 생성 단계를 추가한다. PR 생성에 필요한 쓰기 권한은 해당 작업에 한정하며 신뢰된 실행에서만 별도 자격 증명을 사용한다. 외부 Actions는 신뢰할 수 있는 출처와 고정 커밋 SHA를 사용한다.

## 11. 관리자 업데이트 현황 (P1)

초기 단계에는 GitHub Actions 실행 결과와 PR이 관리 화면 역할을 한다. 별도 웹 관리자 UI는 핵심 자동화 안정화 후 개발한다.

| 표시 정보 | 설명 |
|---|---|
| 제품 | Office / ERP / Members |
| 운영 설치 버전 | 실제 배포된 조합 기준 |
| 후보 버전 | 검증 중인 Release |
| 소스 커밋·해시 | 재현성과 추적용 |
| 상태 | 최신, 후보 대기, 검증 중, 차단, 승인 대기, 배포 완료 |
| 최근 업데이트 | 처리 시각 및 실행 링크 |
| 사용자 동작 | 권한이 있는 관리자만 검증 재요청 또는 승인 경로 열기 |

관리 화면에서 브라우저로 GitHub 토큰을 전달하지 않는다. 향후 서버 측 최소 권한 연동을 적용하며 개인·재정 데이터는 업데이트 로그와 격리한다. main에 병합된 버전과 실제 운영 배포 버전을 구분한다.

## 12. 비용 및 보안 정책

- 확인 기준 네 저장소는 public이며 GitHub 표준 호스팅 러너의 실행 비용은 무료이다.
- GitHub Actions 아티팩트·패키지 저장량, Release 자산 및 Git 저장소 크기 제한은 별도로 관리한다.
- 무료 범위에 맞춰 표준 Linux 러너를 우선 사용하고, 필요한 Windows 검증만 별도 실행한다.
- 불필요한 대형 데모 빌드와 중복 작업을 줄이고, 임시 테스트 아티팩트 보존 기간을 짧게 설정한다.
- 고성능 유료 러너, 외부 저장소, 추가 서비스 및 운영 배포 설정은 사용자 승인 없이 활성화하지 않는다.
- 실제 교적·재정 자료나 백업이 public 저장소 또는 CI 로그에 저장되는 것을 금지한다.
- 보안 규칙과 권한 검증 실패는 일반적인 경고가 아니라 업데이트 차단 조건이다.

## 13. 단계별 개발 계획

| 단계 | 담당 저장소 | 주요 결과 | 완료 기준 |
|---|---|---|---|
| 0. 조사 | 전체 | 기존 Workflow, 배포 설정, Node/Python 버전 및 테스트 조사 | 중복·충돌·제약 목록 작성 |
| 1. 호스트 규격 | saenuree3 | manifest 및 검증 스크립트, 매핑, 실패 처리 | 가상 Release fixture로 단위 테스트 통과 |
| 2. 시범 출시 | hanabok-office | CI, 버전 태그, tgz, manifest, Release 및 알림 | 실제 운영 변경 없이 테스트 Release 처리 |
| 3. 호스트 연결 | saenuree3 | 패키지 설치·검증·후보 PR 자동화 | Office 후보 PR 생성 및 재실행 멱등성 |
| 4. 제품 확장 | hanabok-erp, hanabok-members | 동일 출시 규격 적용 | 각 제품 단독 Release와 업데이트 검증 |
| 5. 통합 안전성 | saenuree3 및 전체 | 동시 업데이트, 권한, DB 격리, 복구 리허설 | 실패 차단과 이전 조합 복구 확인 |
| 6. 운영 연결 | saenuree3 | 승인 기반 배포와 버전 기록 | 사용자 명시 승인 후 첫 운영 배포 |
| 7. 확장 | saenuree3 | 현황 UI, 다중 교회 릴리스 구독 | 선택적 업데이트 정책 검증 |

보수적인 개발 순서: saenuree3 규격 확정 → Office 시범 구현 → 호스트 자동 반영 → ERP → Members → 통합 검증 → 운영 승인.

## 14. 인수 시험 및 완료 조건

| ID | 시나리오 | 예상 결과 |
|---|---|---|
| AT-01 | Office 새 안정 버전 출시 | 유효한 패키지 및 manifest 생성, 호스트 후보 PR 생성 |
| AT-02 | ERP·Members 각각 신규 출시 | 해당 제품만 교체, 다른 제품 고정 버전 유지 (호환 필드 검증 포함) |
| AT-03 | 제품 단위 테스트 실패 | Release 및 알림 없음 |
| AT-04 | 패키지 해시 불일치 | 다운로드 결과 폐기, PR 및 배포 차단 |
| AT-05 | 알 수 없는 제품·저장소 이벤트 | 거부, 외부 URL/명령 실행 없음 |
| AT-06 | 동일 태그/버전/해시 재알림 | 중복 PR 없이 종료 |
| AT-07 | 동일 버전의 다른 해시 | 불변성 위반으로 중단 |
| AT-08 | 호환되지 않는 계약 변경 | 통합 검증 실패, 기존 운영 유지 |
| AT-09 | Firestore 규칙 테스트 실패 | 병합 및 운영 배포 차단 |
| AT-10 | 동시 3개 제품 알림 | 최신 후보 재조회 및 직렬 검증, 잠금 파일 충돌 방지 |
| AT-11 | 이벤트 발송 실패 | 정기 재확인 또는 수동 실행으로 후보 복구 |
| AT-12 | PR 이후 main 변경 | 최신 main 기준 재검증 전 병합 금지 |
| AT-13 | 운영 승인 없는 PR 병합 | 운영 배포 실행 금지 |
| AT-14 | 승인된 배포 실패 | 실패 기록, 직전 검증 조합으로 복구 절차 제공 |
| AT-15 | 외부 PR | 시크릿·쓰기 권한·운영 데이터 접근 금지 |
| AT-16 | Office Windows 앱 | 웹 패키지 업데이트가 Windows 설치판을 변경하지 않음 |
| AT-17 | 업데이트 변경 범위 시험 | 운영 데이터·규칙·색인 자동 변경 없음 |

P0 항목과 AT-01~17을 실증한 후 운영 전환한다. 시험 결과에는 실행 날짜, 대상 SHA, 테스트 결과 및 로그 링크를 남긴다. 미실행 항목은 완료로 표시하지 않는다.

## 15. 향후 다른 교회로 확장하는 방식

공통 제품 Release는 한 번 발행하고 각 교회 호스트가 구독한다. 교회별로 버전 승인 및 배포를 결정한다.

```text
Hanabok Office / ERP / Members
             |
    공통 안정 Release
             |
       +-----+-----+
       |     |     |
    새누리3  A교회  B교회
    독립DB   독립DB  독립DB
```

교회별 환경, 데이터베이스, 관리자 권한과 배포 이력은 분리한다. 공통 제품 업데이트가 개별 교회의 개인정보·재정 데이터를 중앙으로 전송하지 않는다. v1.2에서는 새누리3 한 곳만 대상으로 검증하고, 다중 교회 구독 레지스트리와 안정/미리보기 채널, 선택적 장기지원 버전은 후속 설계로 남긴다.

## 16. Codex 작업 지침

### 16.1 saenuree3에 전달할 첫 작업

1. AGENTS.md, docs/HANABOK_VERSION_POLICY.md, docs/HANABOK_ARCHITECTURE.md, docs/HANABOK_API_CONTRACTS.md, products.json, contracts/v1, 기존 Actions/배포 설정을 읽는다.
2. 기존 기능과 파일 구조를 유지하고 본 명세 P0의 구현 범위와 기존 코드 매핑표를 작성한다.
3. release-manifest 스키마와 fixture를 정의하고 호스트 검증 스크립트를 단위 테스트와 함께 구현한다.
4. 후보 패키지 설치 및 검증을 구현하되 실제 운영 환경과 분리한다.
5. 사용자 승인 없이 운영 배포, DB 변경, 유료 서비스 활성화 및 강제 브랜치 변경을 하지 않는다.
6. 변경 파일, 실행한 테스트, 미완료 사항 및 다음 저장소에서 필요한 작업을 보고한다.

### 16.2 각 제품 저장소에 전달할 작업

1. 해당 저장소의 AGENTS.md, package.json, lockfile, 기존 CI 및 계약 문서를 확인한다.
2. 본 명세의 공통 Release manifest와 패키지 형식을 구현한다.
3. PR/main CI 및 버전 태그 출시 workflow를 추가하거나 기존 것을 확장한다.
4. 검증된 패키지만 Release에 포함하며 비밀값이나 데모 데이터 포함 여부를 검사한다.
5. 호스트 업데이트 알림을 추가하고 최소 권한 인증을 사용한다.
6. 사용자와 합의하지 않은 제품 기능 변경, 운영 배포, 데스크톱 자동 설치 변경을 하지 않는다.
7. 구현 결과와 검증 로그, 테스트 Release 정보, 호스트 연동에 필요한 항목을 보고한다.

## 17. 초기 의사결정 및 검토 필요 사항

| 항목 | v1.1 기준 | 확정 시점 |
|---|---|---|
| 출시 기준 | 안정 태그 기반 | 1단계 |
| 자동 버전 증가 | 초기에는 명시적 버전 증가, 추후 Release PR | 2단계 |
| 패키지 전달 | GitHub Release의 tgz + manifest | 1단계 |
| 교차 저장소 인증 | GitHub App 우선, 제한 PAT 대안 | 2단계 |
| 통합 반영 | 자동 후보 PR, 사용자 승인 병합 | 3단계 |
| 운영 배포 | 별도 사용자 승인 | 6단계 |
| 정기 재확인 | 하루 한 번 | 3단계 |
| 저장소 크기 관리 | 신규 패키지 증가량 모니터링 후 대안 결정 | 3~5단계 |
| 관리 화면 | 후속 P1 | 7단계 |

1단계는 로컬 파일 검증까지 수행한다. 워크플로·Secret·운영 배포 설정은 변경하지 않았다. 기존 vendor 방식에 GitHub Releases를 추가하며, 적용 전 기존 출시·배포 정책과 저장소별 환경을 재조사한다.

## 18. 참고 자료

### 프로젝트 문서 및 소스
- https://github.com/kim130727/saenuree3
- https://github.com/kim130727/saenuree3/blob/main/docs/HANABOK_ARCHITECTURE.md
- https://github.com/kim130727/saenuree3/blob/main/docs/HANABOK_VERSION_POLICY.md
- https://github.com/kim130727/saenuree3/blob/main/products.json
- https://github.com/kim130727/saenuree3/blob/main/frontend/package.json
- https://github.com/kim130727/saenuree3/blob/main/scripts/check_hanabok.ps1
- https://github.com/kim130727/hanabok-office
- https://github.com/kim130727/hanabok-erp
- https://github.com/kim130727/hanabok-members

### 공식 GitHub 문서
- Actions workflow 실행 이벤트: https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows
- 저장소 API(repository_dispatch): https://docs.github.com/en/rest/repos/repos
- workflow 트리거: https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow
- Actions 비용 및 사용량: https://docs.github.com/en/actions/concepts/billing-and-usage
- Actions 요금 정책: https://docs.github.com/en/billing/concepts/product-billing/github-actions

## 19. v1.1 구현 기준과 진행 기록

### 19.1 조사 결과와 P0 매핑

2026-12-29 네 저장소의 로컬 HEAD와 GitHub main이 일치했다. 아래 SHA는 작업 시작 시점의 기준이다.

| 저장소 | HEAD 앞 12자리 | 기존 코드와 후속 작업 |
|---|---|---|
| saenuree3 | 4f82c3e38dd4 | 조사 당시 소셜 피드 동기화만 존재했다. 서버 중단과 함께 제거했다. |
| Office | 07ac88ebf6c7 | Vite와 build:types, src/contracts/ports.ts. 설치된 0.1.0 소스는 ea29aecbb113이다. |
| ERP | d1979ee36fdb | Vite lib와 tsc, contracts/v1. 설치 커밋과 일치한다. |
| Members | e95692e1dc8d | tsc와 Vite lib, src/contracts/ports.ts. 설치된 0.1.0 소스는 fe8ebfa5c5a0이다. |

세 제품은 package-lock.json과 test, build 스크립트를 갖추고 있다. 최초 조사 시 제품별 Actions 파일은 없었다. 로컬 도구는 Python 3.12.4, Node 24.16.0, npm 11.13.0, uv 0.10.2다. CI 버전은 깨끗한 환경에서 설치와 빌드를 확인한 후 고정한다.

| 요구사항 | 기존 기반과 현재 범위 | 남은 작업 |
|---|---|---|
| PRD-001~009 | 각 package.json, lockfile | 2·4단계에 태그 검증, 자동 빌드, 게시, 알림 구현 |
| HUB-001~004 | scripts/hanabok/verify_release.py에서 로컬 입력 대조, 해시 및 tgz 검사 | 3단계에 신뢰한 저장소에서 안정 Release와 태그 대상 커밋을 별도 조회하고 이벤트·수동·정기 실행 연결 |
| HUB-005~007 | products.json 기준 중복, 동일 버전 충돌, 하향 차단 | 직렬화, 격리 설치, 잠금 파일 갱신, Members 조합 변경 검증 |
| HUB-008~011 | scripts/check_hanabok.ps1, Firestore 규칙, frontend 테스트 | Linux 검증, 실제 로드 확인, 실패 보고, 후보 PR, 최신 main 필수 검사 |
| HUB-012~013 | docs/CLOUDFLARE_DEPLOY.md와 9절 | 외부 자동 배포 설정 실사, 승인 분리, 배포 기록과 복구 리허설 |

위 표는 최초 조사 기준이다. 이후 진행 상황은 20~21절을 따른다.

### 19.2 계약 해시와 호환성

1. 호스트의 contracts/v1/ports.ts, contracts/v1/routes.json 순서로 읽는다. demo.ts와 tsconfig.json은 예제와 빌드 설정이므로 제외한다.
2. 각 파일의 CRLF만 LF로 바꾼다. 나머지 바이트와 마지막 개행을 보존한다.
3. 파일별로 위 상대 경로의 UTF-8 바이트, NUL 한 바이트, 정규화된 바이트 수의 ASCII 십진수, NUL 한 바이트, 정규화된 내용을 연결한다. 두 레코드를 이어 SHA-256을 한 번 계산한다.
4. 초기 기준값은 2bcd1822ad2db94f0912c8b94f52fe91d169b4a08613efb7b566d44ea1d2eece 이다. 해시 비교는 대소문자를 구분하지 않는다.
5. 제품은 검증한 호스트 커밋에 고정한 두 원본 파일을 사용해 계산한다. 제품 내부 타입과 원본의 호환성은 제품 테스트 및 호스트 통합 테스트로 입증한다. 원본 변경 시 호환성 검토와 함께 기준값 및 fixture를 갱신한다. 해시 불일치 시 자동 처리를 차단한다.

### 19.3 로컬 검증 실행

saenuree3 루트에서 실행한다. jsonschema는 자동화 전용 의존성이다.

```powershell
python -m pip install -r scripts/hanabok/requirements.txt
python -m unittest discover -s tests/hanabok -v
python scripts/hanabok/verify_release.py --help
```

CLI는 순서대로 manifest와 tgz 경로를 받고 --product, --repository, --tag, --commit을 필수로 받는다. 이 값들은 허용 목록과 독립적으로 조회한 태그 정보에서 공급한다. manifest 자체를 복사하면 출처 검증 효과가 없다. 로컬 도구는 GitHub에 접속하지 않는다.

- schemas/release-manifest.schema.json은 필수 필드와 형식을 정의한다. 필드 간 일치와 호스트 상태는 Python에서 검사한다.
- tests/hanabok/fixtures/office.json은 가상 입력이다. 테스트가 임시 tgz를 생성하고 sha256 자리표시자를 실제 계산값으로 교체한다.
- 종료 코드 0의 VERIFIED_ASSET은 다음 검증 단계로 진행할 수 있다는 의미다. SKIPPED는 이미 같은 조합이다. BLOCKED는 종료 코드 1이며 인자 오류는 2다.
- tgz를 풀어 설치하지 않고 내부 파일명, 패키지 이름과 버전, 설치 훅 등을 검사한다. 파일은 1만 개, 파일 크기 합은 256 MiB까지 허용한다. 배포 전에는 별도로 번들 내용, 데모 데이터, 필수 스타일·타입, 실제 로드를 검사한다.
- 2026-12-29 로컬 단위 테스트 11개 통과. 실제 vendor 3종은 현재 products.json으로 구성한 테스트 입력에서 모두 SKIPPED였다. 원격 Release와 AT-01~17 종단 시험은 미실행이다.

### 19.4 후속 자동화의 실패 처리 기준

같은 제품·버전·커밋·해시와 호스트 기준 커밋의 실패 이력을 유지한다. 네트워크 일시 오류만 최초 시도 후 최대 2회 재시도한다. 무결성·권한·계약 오류는 즉시 차단하고 동일 후보의 반복 PR 생성을 금지한다. 승인된 수동 재검사와 사유를 남기는 버전 건너뛰기를 지원한다. 다른 제품은 차단된 제품의 기존 고정 버전을 유지한 조합으로 재검증한다. 성공한 조합만 단일 후보 PR에 반영한다. 실제 배포 성공 후 마지막 정상 조합을 기록하고 직전 기록을 복구용으로 보존한다.

## 20. v1.2 호스트 자동 업데이트 운영 준비

- Office의 웹 패키지 검사와 태그 출시 워크플로를 도입했다. 기존 버전 0.1.0은 유지한다. 제품 출시와 호스트 통합은 각각 검증한다.
- hanabok-sync.yml은 매일 한국 시각 10시 17분, 제품 알림 또는 수동 실행에서 세 제품을 조회한다. 수동 입력은 제품 ID와 안정 태그를 함께 지정하거나 둘 다 비운다.
- 릴리스 메타데이터에서 태그 커밋과 자산 ID를 확인한다. 준비 작업은 임시 폴더에서 잠금 파일을 갱신한다. 통합 검증은 별도 러너가 같은 산출물로 수행한다. 검증된 조합만 automation/hanabok-packages 브랜치로 제안한다. 수동 변경이나 main 변경이 확인되면 중단한다.
- 호스트 전용 GitHub App에 저장소 콘텐츠와 PR 쓰기 권한을 부여하고 HANABOK_PR_APP_ID 변수와 HANABOK_PR_APP_PRIVATE_KEY 비밀값을 설정한다. 제품 알림용 앱 키와 분리한다. main에 최신 기준 통합 검사를 필수로 지정하고 브랜치 보호와 배포 트리거를 확인한 뒤 활성화한다.
- 설치된 Office 빌드와 호스트가 같은 상위 폴더에 있을 때 `python -m scripts.hanabok.rehearse_office`로 임시 패치 버전을 시험한다. 실제 게시, 브랜치 변경, PR 생성은 수행하지 않는다.
- 향후 보완할 사항은 실패 이력의 영속화와 제품별 격리 재시도다. 현재는 하나의 검증 실패로 그 실행의 전체 후보를 중단한다. 실제 원격 이벤트에서 PR 생성·재실행까지 확인하기 전에는 AT-01과 AT-06을 완료로 표시하지 않는다.

## 21. 세 제품 자동 출시와 통합 복구 시험

- 통합 환경의 모든 영속 데이터와 인증은 saenuree3 Firebase가 담당한다. Office·ERP·Members는 기능 패키지만 제공한다. 독립 앱의 Firebase 설정, Functions, DB 파일 및 데모는 가져오지 않는다. 업무 데이터 쓰기는 호스트 포트와 권한 규칙을 구현하고 검증한 뒤 연결한다.
- 세 제품은 PR과 main에서 웹 패키지를 검사한다. main에 포함된 커밋의 안정 태그와 패키지 버전이 일치하면 GitHub Release를 만들고 호스트에 알린다. 원격 태그 발행과 실제 업데이트 PR 검증은 남아 있다.
- 각 제품에서 npm ci와 npm run build를 마친 뒤 같은 상위 폴더의 saenuree3에서 `python -m scripts.hanabok.rehearse_products`를 실행한다. Python jsonschema, Node 24, Chrome, Java 21과 Firebase CLI가 필요하다. 기존 설치본을 읽고 임시 폴더에 다음 패치 번호와 가상 커밋으로 후보를 만든다.
- 후보 검증, 중복 처리, 설치·잠금 파일·해시 대조, 제품 진입점 빌드, Firebase 에뮬레이터 시험과 웹 빌드를 수행한다. 이어 원래 products.json과 패키지 목록·잠금 파일·vendor를 복구해 같은 검사를 반복한다. 운영 배포 복구는 9.3절에 따라 별도로 승인한다.

## 22. 6단계 운영 승인 배포 및 복구 준비

- `.github/workflows/hanabok-deploy.yml`을 추가했다. `push`나 `pull_request`가 아닌 `workflow_dispatch` 전용이며, 지정한 `target_sha`가 `main` HEAD와 일치할 때만 실행된다.
- 1단계 `verify` 잡은 시크릿 없이 전체 통합 검증(`unittest`, `check_hanabok_ci.py`)을 다시 실행하고 `scripts/hanabok/deploy_record.py`로 `PENDING` 배포 기록 아티팩트를 생성한다.
- 2단계 `deploy` 잡은 GitHub 보호 환경(`environment: production`)의 명시적 승인 후에만 실행되며, Cloudflare Workers 정적 번들(`wrangler deploy --config wrangler.jsonc`)만 배포한다. Firestore 보안 규칙, 색인 및 운영 데이터는 배포하지 않는다.
- `schemas/deployment-record.schema.json`과 `scripts/hanabok/deploy_record.py`는 호스트 커밋, 이전 커밋, `products.json`·`package.json`·`package-lock.json` SHA-256, 세 제품의 버전·커밋·해시, 계약 해시, 배포 상태(`PENDING`, `DEPLOYED`, `DEPLOY_FAILED`, `ROLLED_BACK`)를 검증·기록한다. 배포 실패 시 `DEPLOY_FAILED` 상태와 복구 명령을 요약에 남긴다.
- `scripts/hanabok/prepare_rollback.py`는 실패 배포 기록(`--from-record`) 또는 검증된 이전 호스트 커밋(`--target-commit`)에서 `products.json`, `frontend/package.json`, `frontend/package-lock.json`과 세 `frontend/vendor/*.tgz`만 격리된 출력 폴더로 추출한다. `contracts/v1` 계약 해시가 현재 `HEAD`와 다르면 자동 복구를 차단하고, `firestore.rules` 및 운영 DB는 복구 대상에서 제외한다.
- 실제 첫 운영 배포 전에는 GitHub 저장소에서 `production` Environment 필수 승인자, `CLOUDFLARE_API_TOKEN` 시크릿, `CLOUDFLARE_ACCOUNT_ID` 및 `VITE_FIREBASE_*` 변수 설정과 Cloudflare Workers의 기존 Git 자동 배포 비활성화 여부를 먼저 확인한다.

## 23. 7단계 관리자 업데이트 현황 화면, 전환 점검 및 Firebase 호스트 포트

- **관리자 업데이트 현황 UI (`/#updates`)**: `frontend/src/host/updateStatus.ts`와 `frontend/src/host/AdminUpdateStatusView.tsx`를 추가했다. `products.json`(main 병합 조합)과 사용자가 선택한 `deploy-record.json` 아티팩트(실제 운영 배포 조합)를 브라우저 메모리에서만 대조하며 GitHub 토큰이나 성도·재정 데이터에 접근하지 않는다.
- **원격 전환 준비 점검**: `scripts/hanabok/check_deploy_readiness.py`와 `docs/archive/PRODUCTION_DEPLOY_CHECKLIST.md`를 추가했다. 로컬 정합성, 워크플로 가드레일, 저장소 동기화 상태와 읽기 전용 `--remote` 점검(GitHub `production` 환경·변수·시크릿 등록 여부)을 확인한다.
- **Firebase 문서·전자결재 호스트 포트**: `frontend/src/host/ports.ts`에 `churches/saenuree3` Firestore 규칙을 준수하는 조회 포트(`listOfficial`, `listMine`, `listDepartment`, `listMyExpenses`, `listAllExpenses`)와 본인 `preferences` 저장 포트를 구현했다. 문서 쓰기와 결재·지급 처리는 신뢰된 서버 주입 전까지 `HostPortDisabledError`로 안전하게 차단한다. `contracts/v1` 원본과 계약 해시는 변경하지 않았다.

---

**운영 데이터와 권한을 보존하고, 검증된 웹 패키지만 검토 대상으로 제안한다.**
