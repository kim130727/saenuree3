# Hanabok Dev Studio — 성도 참여형 멀티 AI 개발 스튜디오

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

## Cloudflare 공개 체험 (2026-12-15)

1. [Studio](https://saenuree3.kim130727.workers.dev/dev-studio)에 기존 홈페이지의 체험 계정으로 로그인한다. 별도 코드가 필요 없다.
2. 업무 관리 → 업무 등록에서 가상 업무를 공개한다. 성도 화면으로 돌아와 도구를 선택하고 참여한다. 다른 브라우저에서 같은 체험 계정으로 로그인해 목록 새로고침을 누르면 공유 상태를 확인할 수 있다.
3. 등록과 예약 소유권은 브라우저의 로컬 계정별 임의 식별자로 구분한다. 같은 브라우저 프로필의 탭끼리는 공유한다. 사이트 데이터를 지우면 이전 소유권을 복구할 수 없다. 활성 예약은 2시간 후 만료된다.
4. 업무, 참여 별칭, PR 링크는 공개된다. 등록한 브라우저에서만 수정하거나 숨길 수 있다. 프롬프트를 사용하기 전에 내용을 검토하고 실제 교인 정보, 계정 정보, 민감한 자료를 넣지 않는다. PR 제출은 주소 등록이며 검증 또는 병합을 수행하지 않는다.

### 배포 구성

- 공개 체험은 `/api/devstudio/*`만 Worker로 보낸다. 다른 기능은 기존 정적 사이트로 유지한다. 서버 로그인, Django 관리자 권한, 전자결재 데이터와 연결하지 않는다.
- 별도 LOGIN 역할 `studio_pilot_api`를 만든 뒤 DB 소유자로 `frontend/worker/schema.sql`을 최초 한 번만 적용한다. 기존 환경에는 이미 적용됐다. 제한된 역할의 연결 문자열만 Worker Secret `STUDIO_DATABASE_URL`로 설정한다. 프론트엔드 환경 변수와 Git에 저장하지 않는다.
- 배포할 때 확인한 main SHA를 Wrangler의 `--var STUDIO_MAIN_SHA:<40자리 SHA>`로 갱신한다. 이 값은 새 예약에만 적용된다. 설정이 없으면 공개 GitHub API에 조회하고 확인에 실패하면 예약을 거절한다.
- 최대 60건을 동시에 표시한다. 삭제와 제출 후 숨김은 표시 슬롯을 반환하고 DB 행은 남긴다. 자동 폴링은 하지 않는다. Cloudflare의 IP별 요청 제한은 위치별 60초에 약 60건이다. 계정 전체 비용 상한을 보장하지 않는다.

## 로컬 Django 사용 안내 (2026-12-15)

아래 기획 원문은 전체 로드맵이다. 현재 구현 범위는 직접 실행 방식의 웹 MVP다.

1. 로컬 SQLite 개발 DB에서만 `python manage.py migrate devstudio`를 실행한다. Django와 Vite를 함께 실행한다. 프론트엔드 단독 모드에서는 공동 예약이 비활성화된다.
2. 예약 시 로컬 `origin/main` 참조의 커밋을 사용한다. 관리자가 미리 `git fetch origin main`으로 갱신한다. Git이 없는 환경에서는 검증한 main 커밋의 40자리 해시를 `DEVSTUDIO_MAIN_SHA`로 지정한다. 기준값이 없으면 예약을 거절한다.
3. 교회 관리자 또는 슈퍼유저가 설정 아래 Hanabok Dev Studio → 업무 관리에서 낮은 위험의 업무를 공개한다. 예를 들어 `frontend/src/App.tsx`에서 일정 안내 문구를 개선하고 360px 화면과 frontend-build 검사를 완료 조건으로 지정한다. 삭제하면 목록에서 숨기고 이력을 보존한다.
4. 성도는 `/dev-studio`에서 도구와 업무를 선택한다. 예약은 2시간이며 연장할 수 있다. 목록은 30초마다 갱신한다. 만료된 예약은 목록에서 즉시 제외하고 다음 예약·편집 시 종료 상태를 기록한다. 작업을 중단하려면 개인 도구에서 먼저 실행을 중지하고 예약을 취소한다.
5. 직접 테스트한 뒤 지정 저장소의 PR 주소를 제출한다. 제출은 링크 등록만 의미한다. 관리자는 `/dev-studio/admin`에서 GitHub로 이동해 작성자, 변경 경로, 검사 결과와 충돌을 직접 확인한다. 현재 웹 화면에는 제출 취소·재개, 자동 검증, 병합 기능이 없다.

### 남은 검증과 작업

- P0에서는 각 도구의 실제 로그인, 한도, 비용과 개인 fork PR 1건씩을 검증해야 한다. 현재는 세 도구 모두 명세 전달까지만 지원한다.
- P2~P5 작업은 [ADR-010](../DECISIONS.md)에 정리했다. GitHub 연동 시 고정 저장소 및 PR 번호를 기준으로 서명된 webhook을 수신하고 delivery ID로 중복을 제거한다. head SHA 변경 시 기존 검사와 승인 결과는 무효화한다.

## 기획 원문

- 버전: v0.1 기획안 | 2026-12-15
- 대상: [새누리3교회 통합 사역 플랫폼](https://github.com/kim130727/saenuree3)
- 목표: 코딩을 모르는 성도가 사전에 정의된 업무를 선택하고 자신의 AI 도구로 개발에 참여하며, 관리자가 최종 병합을 승인한다.
- 범위: Codex, Google Antigravity, Claude Code. Gemini CLI는 별도 엔진으로 추가하지 않는다. 교회 상시 PC 및 화상회의 시스템은 제외한다.

## 1. 현황과 설계 원칙

기존 README 및 AGENTS.md 기준 Django 5.2+, React/TypeScript/Vite/Tailwind, accounts·approvals·workspace 구조를 유지한다. 기본 브랜치는 main이며 저장소는 공개 상태다. 기존 전자결재 모델, URL, 권한 판단 규칙을 보존한다. 신규 개발은 독립 브랜치와 테스트 DB에서 수행하고 운영 배포·DB 마이그레이션·유료 서비스 활성화는 별도 승인을 받는다.

- Task First: 관리자가 작업 범위, 완료 조건, 테스트를 먼저 정의한다.
- Provider Choice: 성도가 보유한 AI 도구를 선택한다. 세 구독을 모두 보유할 필요는 없다.
- Personal Consent: 각 성도가 자신의 계정으로 직접 로그인하고 작업을 승인한다. 계정·토큰 공유 및 사용량 중앙 집중은 금지한다.
- Human Approval: 자동 커밋은 가능하되 main 병합과 운영 배포는 관리자만 승인한다.
- Low Cost: 기존 구독 및 무료 실행 환경을 우선하되 한도 소진 시 정지한다. 유료 API로 자동 전환하지 않는다.

## 2. AI 엔진별 지원 정책

| 엔진 | 개인 사용 경로 | 통합 후보 | MVP 기본 방식 | 완전 자동화 조건 |
|---|---|---|---|---|
| Codex | ChatGPT Plus 등 지원 계정으로 공식 Codex 로그인 | Codex CLI, exec, app-server, 공식 Sign in with ChatGPT | 공식 CLI를 로컬에서 사용자가 실행 | 공식 오픈소스/로컬 연동 자격 및 권한 검증, 승인 요청 처리 |
| Antigravity | 개인 Google 계정 및 해당 플랜 | 공식 App, agy CLI, SDK, Remote Agents | 공식 App/CLI로 Task 전달 및 사용자 실행 | CLI 비대화형 실행·구독 적용 조건 및 SDK 인증/비용 검증 |
| Claude Code | 해당 Claude 유료 구독 또는 지원 계정 | 공식 CLI, Claude Code 클라우드, Agent SDK | 공식 Claude Code에서 사용자 직접 실행 | 외부 제품 자동화 인증 정책 확인; 필요한 경우 별도 승인된 API 키 |

### 중요한 제약

- ChatGPT Plus는 Claude나 Antigravity 사용량을 제공하지 않는다. 각 서비스의 계정과 요금제가 독립적이다.
- Codex의 Sign in with ChatGPT 구독 연동은 공식 로컬·오픈소스 지원 조건과 실제 승인 범위를 검증해야 한다. 원격 호스팅 방식은 별도 접근 조건 확인이 필요하다.
- Antigravity는 공식 CLI 및 SDK를 제공하지만, 개인 Google 구독이 제3자 앱의 모든 자동화 실행에 적용된다고 가정하지 않는다. 기업용 ADC/Vertex/API 인증은 별도 비용이 발생할 수 있다.
- Anthropic 공식 문서는 외부 제품 및 Agent SDK 개발에 API 키 또는 지원 클라우드 인증 사용을 권고한다. 따라서 Claude 구독을 커스텀 스튜디오의 무인 SDK 실행에 사용할 수 있다고 약속하지 않는다. 개인 공식 Claude Code 작업과 API 기반 자동화를 분리한다.
- 공통 안전 대안은 Task 프롬프트 복사/파일 생성 → 공식 도구에서 직접 작업 → Studio에서 변경 확인·테스트·PR 생성이다. 문서화되지 않은 로그인 우회, 토큰 추출, UI 자동 클릭, 사용량 제한 우회는 구현하지 않는다.

## 3. 아키텍처

```mermaid
flowchart TD
    A[관리자 Task 작성] --> B[Hanabok Dev Studio 웹]
    C[성도 로그인 및 Task 선택] --> B
    B --> D[Task 잠금 및 작업 명세 발급]
    D --> E[개인 PC Runner 또는 허용된 격리 환경]
    E --> F[Codex Adapter]
    E --> G[Antigravity Adapter]
    E --> H[Claude Code Adapter]
    F --> I[독립 브랜치 또는 Fork 작업 공간]
    G --> I
    H --> I
    I --> J[변경 범위 검사 및 테스트]
    J --> K[Commit / Push / PR]
    K --> L[GitHub CI 및 관리자 검토]
    L --> M[관리자 병합]
    M --> N[별도 운영 배포 승인]
```

웹은 업무와 상태를 관리하고 AI 실행은 성도 PC 또는 공급자가 허용하는 격리 환경에서 담당한다. 교회 서버에 개인 AI 자격 증명을 저장하지 않는다. 초기에는 웹에서 프롬프트와 작업 명세를 내려받아 공식 도구를 실행하는 방식으로 시작한다. 이후 서명된 작업 명세를 처리하는 로컬 Runner를 추가한다. Codespaces는 선택 사항이며 개인별 무료 한도 및 인증 호환성을 먼저 확인한다.

## 4. 사용자 화면

### 성도용 `/dev-studio`

```text
Hanabok Dev Studio                    내 기여  3건
-------------------------------------------------
AI 도구 선택   [Codex] [Antigravity] [Claude Code]
연결 상태      로그인 필요 / 준비 / 제한 도달
-------------------------------------------------
#101 교회 일정 모바일 UI 개선           쉬움
목표: 작은 화면에서 일정이 겹치지 않도록 개선
수정 범위: 지정된 일정 UI 및 테스트 파일
[업무 상세] [참여하기]
-------------------------------------------------
#102 주보 화면 접근성 개선               쉬움
[업무 상세] [참여하기]
-------------------------------------------------
내 작업: 작업 준비 → 개발 → 테스트 → PR → 승인 대기
[진행 로그] [중단] [검토 요청]
```

참여 버튼은 Task를 예약한다. 엔진의 지원 상태에 따라 공식 앱 열기/프롬프트 복사 또는 승인된 자동 실행 버튼을 제공한다. 실행 전에 작업 범위와 예상 사용량 제한을 안내한다. 코딩을 모르는 사용자가 Git 명령을 직접 입력하지 않도록 한다.

### 관리자용 `/dev-studio/admin`

Task 등록·분할·우선순위·의존성·수정 범위 지정, 참여자 및 엔진별 상태, CI 결과, 변경 파일 및 diff, 화면 미리보기, 보안 경고, 수정 요청, 병합 승인, 기여 기록을 제공한다. 운영 배포는 별도 화면 및 권한으로 분리한다. 진행률은 실제 이벤트에 기반하고 제공되지 않는 토큰 수/정확한 완료율은 표시하지 않는다.

## 5. Task 표준 명세

```yaml
id: CH-101
module: church-admin
title: 일정 모바일 UI 개선
objective: 작은 화면에서 일정 카드가 겹치지 않도록 수정
base_ref: main
base_sha: <task 예약 시 실제 SHA 기록>
allowed_paths:
  - frontend/src/<실제 일정 컴포넌트 경로>/**
  - frontend/src/<실제 일정 테스트 경로>/**
blocked_paths:
  - backend/accounts/**
  - backend/approvals/**
  - .github/workflows/**
  - AGENTS.md
acceptance:
  - 360px 모바일 화면에서 가로 스크롤 없음
  - 기존 일정 데이터 및 권한 동작 유지
checks:
  - frontend-build
risk: low
max_attempts: 2
requires_admin_merge: true
```

경로는 예시이며 실제 코드 트리 확인 후 지정한다. 테스트 명령은 관리자가 등록한 허용 목록의 ID로 관리하며 사용자 입력을 셸 명령으로 실행하지 않는다. AI 공통 지침은 AGENTS.md를 원본으로 유지하고 엔진별 지침 파일(CLAUDE.md 등)은 이를 참조한다. Antigravity 지침 형식은 설치 버전 공식 문서에 맞춘다.

## 6. 상태 및 실행 흐름

`OPEN → RESERVED → READY → RUNNING → VALIDATING → PR_OPEN → REVIEW → MERGED`

예외 상태: `AUTH_REQUIRED`, `QUOTA_EXHAUSTED`, `FAILED`, `CANCELLED`, `CHANGES_REQUESTED`, `CONFLICT`, `EXPIRED`.

1. 관리자 Task 작성 및 공개. 의존성 충족 여부 검사.
2. 성도 엔진 선택 및 Task 예약. DB 트랜잭션으로 중복 예약 방지, 만료 및 heartbeat 처리.
3. 기준 SHA 고정, 독립 worktree/fork/브랜치 생성. 예: `task/CH-101/run-8f21`.
4. 승인된 작업 명세와 AGENTS.md를 공식 엔진에 전달. 지원되는 경우에만 자동 실행.
5. 변경 범위, 민감정보, 심볼릭 링크, 예상 외 파일 변경 검사. 실패 시 PR 생성을 차단한다.
6. 지정된 테스트를 실행한다. 실패 시 최대 2회 수정 시도(기본값, 관리자 변경 가능).
7. Runner가 직접 커밋·push·PR 생성. 권한이 없는 사용자는 개인 fork에서 PR을 제출한다.
8. 독립 CI로 재검증. 관리자 검토 후 병합 또는 수정 요청. 충돌은 별도 상태로 처리하며 자동 덮어쓰기 금지.
9. 배포 승인 및 릴리스 기록은 기존 운영 정책에 따른다.

## 7. 공통 Provider Adapter

```ts
type Provider = 'codex' | 'antigravity' | 'claude';
type Mode = 'guided' | 'approved-local' | 'approved-api';
interface ProviderAdapter {
  capabilities(): Promise<{
    modes: Mode[]; streaming: boolean; cancellation: boolean;
    approvals: boolean;
  }>;
  checkAuth(): Promise<'ready' | 'required' | 'unknown'>;
  prepare(task: TaskSpec, workspace: string): Promise<RunPlan>;
  start(plan: RunPlan, consent: RunConsent): Promise<RunHandle>;
  cancel(runId: string): Promise<void>;
}
```

설계용 인터페이스이며 실제 SDK의 API 명칭이 아니다. 엔진별 설치 버전과 기능 검증 후 구현한다. guided 모드에서는 start가 공식 도구에서 사용자가 작업하도록 안내하며 완료는 Git 변경 또는 사용자 제출로 확인한다. 자동 모드는 공식 지원 확인 이후 기능 플래그로 활성화한다. 모든 Git 작업과 테스트 검증은 공통 Runner에 두어 모델별 구현 차이를 최소화한다.

## 8. 데이터 모델 및 API

| 모델 | 핵심 필드 |
|---|---|
| DevTask | id, title, module, specification, priority, risk, status, base_sha, created_by |
| TaskDependency | task_id, prerequisite_id |
| TaskLease | task_id, user_id, expires_at, heartbeat_at |
| DevRun | task_id, user_id, provider, mode, status, branch, base_sha, started_at, ended_at |
| RunEvent | run_id, sequence, event_type, sanitized_message, created_at |
| TestResult | run_id, check_id, result, duration, log_ref |
| PullRequestLink | run_id, repo, pr_number, head_sha, url, ci_status |
| ReviewDecision | run_id, reviewer_id, decision, reviewed_sha, reason |
| AuditEvent | actor, action, object_id, timestamp |

AI OAuth 토큰/API 키는 위 DB에 저장하지 않는다. 작업 예약은 활성 lease 유일 제약과 트랜잭션 잠금으로 보장한다. 상태 전이는 서버가 검증하고 중복 이벤트 및 webhook 재전송은 idempotency key로 처리한다.

| API (제안) | 목적 |
|---|---|
| GET /api/devstudio/tasks/ | 참여 가능 목록 |
| POST /api/devstudio/tasks/{id}/claim/ | Task 예약 |
| POST /api/devstudio/runs/ | 실행 레코드/서명된 작업 명세 생성 |
| POST /api/devstudio/runs/{id}/events/ | 제한된 실행 토큰으로 상태 보고 |
| POST /api/devstudio/runs/{id}/cancel/ | 실행 중단 요청 |
| POST /api/devstudio/runs/{id}/submit/ | PR 연결 및 검증 요청 |
| POST /api/devstudio/reviews/{id}/decision/ | 관리자 검토 결정 |
| POST /api/devstudio/github/webhook/ | 서명 검증된 CI/PR 이벤트 동기화 |

SSE는 웹 상태 표시용 선택 기술이다. 초기 MVP는 폴링으로 단순화할 수 있다.

## 9. GitHub와 보안 설계

- 성도별 GitHub 계정을 사용한다. 교회 조직 계정은 저장소 소유 용도로만 사용하고 공용 비밀번호/PAT 공유 금지.
- 초기 공개 저장소는 fork PR을 우선 사용한다. 교회 소유 조직으로 이전하는 것은 별도 승인 사항이다.
- 관리자 전용 main 병합, 필수 CI 검사, 최신 SHA 승인, 직접 push 및 force push 제한을 ruleset/branch protection으로 설정한다. 적용 가능 여부는 요금제에서 검증한다.
- GitHub App을 도입할 경우 저장소 범위 및 최소 권한을 적용한다. 일반 Runner에 관리자 토큰을 전달하지 않는다.
- fork PR CI는 운영 secret 없이 실행한다. 신뢰되지 않은 PR 코드를 권한 있는 `pull_request_target` 컨텍스트에서 실행하지 않는다.
- 실교적, 헌금, 상담, 재정, 전자결재 데이터 및 운영 DB/환경 파일을 AI 환경에 제공하지 않는다. 가상 데이터만 사용한다.
- 작업은 격리된 환경에서 실행한다. 로컬 Runner는 사용자 홈/자격 증명 디렉터리 접근을 차단하고 네트워크 및 명령 실행 범위를 제한한다. 샌드박스 권한 해제 옵션을 기본으로 쓰지 않는다.
- Runner는 외부 접속을 받는 임의 셸 서버가 아니다. 사용자 승인과 짧은 수명의 작업 토큰, 서명된 명세, 대상 저장소 고정, 로그 마스킹을 적용한다.
- 공개 저장소의 소스·라이선스·비밀정보 이력을 검토한다. AI가 외부 코드를 무분별하게 복제하지 않도록 기존 오픈소스 규칙을 적용한다.
- 관리자 승인과 CI는 보안 취약점 부재를 보증하지 않는다. 고위험 작업은 관리자/숙련 개발자만 수행한다.

## 10. 저장소 적용 구조

```text
saenuree3/
├── AGENTS.md
├── CLAUDE.md                 # 필요 시 공통 지침 참조
├── backend/devstudio/       # 신규 Django 앱
├── frontend/src/devstudio/  # 신규 React 모듈(실제 라우팅에 맞춤)
├── tools/devstudio-runner/
│   ├── adapters/
│   │   ├── codex.ts
│   │   ├── antigravity.ts
│   │   └── claude.ts
│   ├── git/
│   ├── validation/
│   └── security/
├── .github/workflows/       # CI, 관리자 승인 흐름
├── .devcontainer/           # 선택: Codespaces
└── docs/DEV_STUDIO.md
```

기존 테스트: `python manage.py test accounts approvals workspace -v 2` 및 `npm run build`. 신규 devstudio 테스트도 추가한다. AGENTS.md에 따라 ADR과 CHANGELOG를 갱신한다. 운영 DB 적용은 별도 승인한다.

## 11. 비용과 운영

| 항목 | 원칙 |
|---|---|
| 개인 AI 구독 | 이미 가입한 서비스만 자발적으로 활용; 추가 가입 강요 없음 |
| 로컬 실행 | 성도 PC 사용; 교회 상시 PC 불필요 |
| Codespaces | 개인 무료 한도 내 선택 사용, 한도 소진 시 중지 |
| GitHub Actions | 공개 저장소 표준 러너 등 적용 가능한 무료 범위 확인 |
| Studio 서버 | 기존 인프라 우선; 실행 로그 용량과 DB 사용량 제한 |
| API 사용 | 기본 비활성화. 공급자 정책상 필요한 경우 예산·승인 후 별도 활성화 |

추가 비용 0원은 목표이며 보장하지 않는다. 계정별 사용 한도와 서비스 정책은 변동될 수 있다. 사용량을 합산하거나 계정을 돌려 제한을 우회하지 않는다. 성도별 동시 실행 기본 1개, 소규모 파일럿 전체 3개 이하를 제안한다. GitHub CI 및 저장 공간은 실제 사용량을 측정한다.

## 12. 단계별 로드맵 및 완료 기준

| 단계 | 구현 | 완료 기준 |
|---|---|---|
| P0 기술 검증 | 각 엔진 공식 로그인, 샘플 Task, 권한·비용 확인 | 엔진마다 guided 작업 1건 PR 생성; 자동 실행은 별도 검증표 기록 |
| P1 웹 MVP | Task CRUD, 예약, 엔진 선택, 프롬프트 전달, PR 상태 | 성도 3명 서로 다른 Task 선택, 중복 예약 차단 |
| P2 공통 Runner | 격리 workspace, 검증, 커밋, PR 생성 | 실패·취소·범위 위반 테스트 통과 |
| P3 승인된 엔진 자동화 | Codex 우선, Antigravity/Claude는 지원 범위별 활성화 | 각 엔진 인증·권한·비용·실행 검증 통과 시에만 활성화 |
| P4 관리자 리뷰 | CI, diff, 미리보기, 수정 요청, 병합 | 일반 계정 main 병합 불가, 관리자 최신 SHA 승인 |
| P5 확장 | 의존성 시각화, 기여 통계, Task 분할 보조 | 파일럿 결과에 따라 동시 작업 수 조정 |

### 필수 인수 테스트

- 3명이 같은 Task를 요청해도 단일 lease만 활성화된다.
- 계정 만료/한도 소진은 안전하게 중단되고 다른 사람 계정이나 유료 API로 자동 전환되지 않는다.
- 허용 범위 밖 파일, secret, CI 변경 시 제출 차단 또는 관리자 고위험 검토로 전환된다.
- 테스트 실패 및 PR 충돌은 병합 불가 상태로 표시된다.
- 취소 시 지원되는 엔진은 실제 프로세스를 정지하고, guided 모드는 사용자가 공식 도구에서 중단하도록 안내한다.
- 일반 성도는 운영 데이터, 운영 배포, 관리자 권한에 접근할 수 없다.
- 엔진 미설치/오프라인/로그 누락 상태를 완료로 오인하지 않는다.

## 13. Codex 구현 지시서

이 기획서를 `docs/archive/DEV_STUDIO.md`에 추가하는 별도 `feat/dev-studio-mvp` 브랜치에서 시작하라. 먼저 AGENTS.md 및 기존 코드/라우팅/권한/테스트/오픈소스 참조를 분석하라. 기존 전자결재를 수정하거나 운영 환경에 접근하지 말라.

P0/P1 범위로 신규 Django 모델과 권한, Task 예약 API, React 성도용·관리자용 화면, 세 엔진 선택과 프롬프트 내보내기, PR 연동 설계를 구현하라. 공급자별 공식 지원이 확인되지 않은 자동 실행은 모의 성공으로 구현하지 말고 `guided`로 표시하라. P2 이후는 별도 ADR 및 작업 목록으로 남겨라. 모든 테스트와 빌드를 실행한 뒤 변경 요약·검증 결과·미검증 항목을 보고하고 PR을 생성하라. main 병합, 유료 서비스 활성화, 운영 배포는 하지 말라.

## 14. 공식 참고 문서 및 확인 범위

- 저장소: https://github.com/kim130727/saenuree3
- 개발 규칙: https://github.com/kim130727/saenuree3/blob/main/AGENTS.md
- Codex 플랫폼: https://developers.openai.com/blog/codex-as-a-platform
- OpenAI 구독 연동: https://developers.openai.com/siwc/token-sharing-open-source
- Codex app-server 연동: https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server
- Antigravity 인증: https://antigravity.google/docs/install/
- Antigravity CLI 기능: https://antigravity.google/docs/cli/features/
- Antigravity SDK 시작: https://antigravity.google/docs/getting-started/
- Claude Code 법률/인증 정책: https://code.claude.com/docs/en/legal-and-compliance
- Claude Code 개요: https://code.claude.com/docs/en/overview

2026-12-15 기준 공식 문서 검색 및 앞서 확인한 저장소 README/AGENTS.md에 근거한 기획이다. 실제 세 계정 로그인, CLI 설치, 구독 차감, API 비용, Codespaces 호환성, GitHub ruleset 적용 및 end-to-end 실행은 아직 검증하지 않았다. 제안한 모델명·경로·UI·동시 실행 수는 구현 전 검토가 필요한 설계 결정이다. 저장소에는 아직 변경을 적용하지 않았다.
