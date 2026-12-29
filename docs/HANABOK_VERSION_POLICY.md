# 하나복 버전 관리와 통합 검증

[통합 기획안](HANABOK_PLAN.md) · [저장소별 작업표](HANABOK_ARCHITECTURE.md) · [제품 목록](../products.json)

## 무엇을 버전으로 관리하는가

| 구분 | 관리 기준 |
|---|---|
| 제품별 웹 패키지 | `@hanabok/office`, `@hanabok/erp`, `@hanabok/members`를 호스트에서 사용한다. 각 저장소에서 자체 버전과 태그, 잠금 파일, 변경 기록을 관리한다. |
| Office Windows 앱 | 웹 편집기 버전과 설치 파일 버전·해시를 함께 기록한다. 웹 검증만으로 설치판 출시를 판단하지 않는다. |
| 공통 규격 | `contracts/v1/`에서 타입과 가상 예제를 함께 검증한다. 기존 소비자가 깨지는 필드 삭제·의미 변경은 다음 규격과 이전 버전 공존 계획을 마련한다. |
| 호스트 | Django, 권한, 업무 서비스, DB 이력과 세 패키지를 함께 시험한 조합을 관리한다. Django 앱을 각 제품의 Wheel로 배포하지 않는다. |

`products.json`의 `source=package`는 `frontend/vendor/`의 검증한 압축 패키지를 사용한다는 뜻이다. 제품 버전이 같아도 커밋과 SHA-256을 대조한다. `approval-erp.members`는 호스트가 함께 검증할 교적 버전이며 두 React 패키지 사이에 직접 의존성을 두지 않는다. 독립 제품은 각각 `MAJOR.MINOR.PATCH`와 `v0.1.0` 형식의 태그를 사용한다. 0.x에서 호환성을 깨면 마이너 버전과 이관 지침을 갱신한다. 1.0 이후에는 호환성 파괴, 호환 기능 추가, 수정에 각각 메이저·마이너·패치를 올린다.

## 자동 업데이트용 릴리스 검사

[자동 업데이트 v1.1](HANABOK_AUTO_UPDATE_SPEC.md#19-v11-구현-기준과-진행-기록)의 계약 해시와 태그 규칙을 적용한다. 루트에서 `python -m unittest discover -s tests/hanabok -v`로 가상 릴리스와 기존 vendor 조합을 확인한다. 설치와 통합 검증은 별도 단계다.

## 현재 호스트에서 실행 가능한 검사

Windows PowerShell 저장소 루트에서 실행한다. 의존성이 설치되어 있으면 마지막 줄만 실행한다.

```powershell
uv sync --project backend --frozen
npm.cmd ci --prefix frontend
.\scripts\check_hanabok.ps1
```

스크립트는 Django의 `accounts approvals workspace`와 `erp members` 회귀 테스트 후 `npm test`와 `npm run build`를 수행한다. 버전 조합, [고정 경로](../contracts/v1/routes.json), 세션·권한, 공통 타입과 가상 예제, 호스트 웹 빌드를 확인한다. SQLite에서는 PostgreSQL 전용 행 잠금 검사가 생략된다. [제안 API](HANABOK_API_CONTRACTS.md), 외부 패키지 설치와 데스크톱 실행은 포함하지 않는다.

가상 예제만 수정한 경우 `npm.cmd test --prefix frontend`로 빠르게 확인할 수 있다. 호스트는 저장소 루트의 `contracts/v1`도 필요하다. 독립 제품은 공통 타입의 검증된 사본과 테스트를 자체 저장소에 포함하여 단독 빌드한다.

## 각 제품에서 처음 마련할 명령

아래 명령은 독립 프로젝트가 구현할 목표다. 현재 빈 폴더에서 실행할 수 있는 스크립트가 아니다.

| 명령 | 합격 기준 |
|---|---|
| `npm run dev` | 정적 데모가 호스트와 DB 없이 동작한다. 새로고침 시 가상 데이터가 초기화된다. |
| `npm test` | 타입, 업무 흐름, 실패·권한 상태, 가상 어댑터를 검사한다. |
| `npm run build` | `dist/`에 ES 모듈, 타입 선언과 필요한 스타일·자산을 만든다. |
| `npm run build:demo` | `dist-demo/`에 정적 시연 화면을 만든다. 실제 API와 비밀값이 없다. |
| `npm pack --dry-run` 후 `npm pack` | 배포 목록을 먼저 확인하고 제품 코드·타입·스타일·필수 자산·라이선스만 담는다. 데모, 가상 명부, 역할 전환과 운영 설정을 제외한다. |

## 패키지 갱신과 복구

1. 제품 저장소에서 태그·커밋, 파일 해시, 지원 규격과 변경점을 기록한다. 동명 공개 패키지를 임의로 설치하지 않는다.
2. 호스트의 별도 로컬 환경에서 실제 압축 파일을 설치한다. 기존 컴포넌트와 후보 패키지를 선택해서 시험하고 어느 구현체가 로드됐는지 확인한다. React 중복 로딩, 스타일 충돌, 동적 자산 경로와 실제 네트워크 요청을 점검한다.
3. 검증한 압축 파일만 `frontend/vendor/`에 두고 `frontend`에서 `npm.cmd install ./vendor/<파일명>.tgz`로 갱신한다. `products.json`의 버전, 커밋과 SHA-256을 맞추고 `backend/workspace/test_hanabok_contracts.py`로 검증한다. `package-lock.json`과 실제 설치 버전을 확인한다. 매니페스트의 숫자 변경만으로는 업데이트되지 않는다.
4. 호스트 통합 검사, 각 제품의 인수 시험과 격리 PostgreSQL 동시성 검사를 실시한다. 패키지 변경만으로 Django 마이그레이션을 발생시키지 않는다. API·DB 변경이 필요하면 호스트에서 별도 호환성 및 가상 데이터 업그레이드 시험을 진행한다.
5. 오류 시 이전 호스트 커밋과 잠금 파일·패키지 조합을 복원해 재검사한다. 변경된 DB는 구버전 코드와 호환되는지 먼저 판단한다. 복구는 별도 복사본에서 시험하며 운영 DB를 자동으로 되돌리지 않는다. 운영 배포·DB 변경·외부 게시와 유료 서비스 활성화는 별도 승인 후 진행한다.
