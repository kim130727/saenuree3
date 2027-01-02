# 하나복 원격 실증 및 운영 승인 배포 전환 체크리스트

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

이 문서는 `saenuree3`와 세 제품 저장소(`hanabok-office`, `hanabok-erp`, `hanabok-members`)를 실제 원격 자동 업데이트 및 운영 승인 배포로 전환하기 전에 확인해야 하는 항목을 정리한다. **모든 원격 설정 변경과 첫 운영 배포는 관리자 명시 승인 후 진행한다.**

## 1. 사전 자동 점검

로컬 저장소 정합성과 워크플로 가드레일을 확인한다. GitHub CLI(`gh`)가 로그인된 경우 `--remote` 옵션으로 읽기 전용 원격 점검을 함께 수행할 수 있다.

```powershell
python -m scripts.hanabok.check_deploy_readiness
python -m scripts.hanabok.check_deploy_readiness --remote
```

## 2. GitHub 저장소 설정 (`kim130727/saenuree3`)

### 2.1 보호 환경 (`production`)
- **Settings → Environments → `production`** 생성
- **Required reviewers**에 운영 배포 승인자 등록 (최소 1인)
- **Deployment branches and tags**: `Selected branches` → `main`만 허용

### 2.2 Repository Variables (비비밀 공개 설정)
| 변수명 | 용도 |
|---|---|
| `HANABOK_PR_APP_ID` | 후보 PR 생성용 호스트 전용 GitHub App ID |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare 계정 ID |
| `VITE_FIREBASE_PROJECT_ID` | `saenuree3` |
| `VITE_FIREBASE_APP_ID` | `saenuree3` 웹 앱 ID |
| `VITE_FIREBASE_API_KEY` | `saenuree3` 웹 API 키 |
| `VITE_FIREBASE_AUTH_DOMAIN` | `saenuree3` Firebase Auth 도메인 |
| `VITE_RHWP_STUDIO_URL` | (선택) 자체 호스팅 rhwp-studio URL |

### 2.3 Repository Secrets (비밀값)
| 시크릿명 | 권한 범위 |
|---|---|
| `HANABOK_PR_APP_PRIVATE_KEY` | `saenuree3` 저장소 `contents: write`, `pull_requests: write` 전용 |
| `CLOUDFLARE_API_TOKEN` | `saenuree3` Worker 배포 최소 권한 토큰 (DB/DNS 변경 권한 제외) |

### 2.4 브랜치 보호 (`main`)
- PR 병합 전 필수 상태 검사로 `Hanabok integration / integration` 지정
- 최신 `main` 기준 재검증(Require branches to be up to date) 활성화

## 3. Cloudflare Workers 기존 자동 배포 점검

- Cloudflare Dashboard의 `saenuree3` Worker 설정에서 **Git 자동 배포(main push 시 자동 배포)**가 켜져 있는지 확인한다.
- 자동 배포가 켜져 있으면 PR 병합만으로 운영이 변경되어 승인 정책(AT-13)과 충돌하므로, 사용자 승인 후 비활성화하고 `.github/workflows/hanabok-deploy.yml` 경로로 단일화한다.

## 4. 원격 실증 및 첫 승인 배포 절차

1. 제품 저장소(`hanabok-office`, `hanabok-erp`, `hanabok-members`)의 미푸시 커밋을 `origin/main`에 반영한다.
2. 테스트용 패치 태그(`v0.1.1` 등)로 제품 Release 생성 → `hanabok-sync.yml` 실행 → `automation/hanabok-packages` 후보 PR 생성 및 재실행 멱등성(AT-01, AT-06)을 확인한다.
3. PR 검토·병합 후에도 운영 배포가 자동 실행되지 않는지 확인한다(AT-13).
4. **Actions → Hanabok approved production deploy**에서 `target_sha`(정확한 40자 `main` HEAD)와 사유를 입력해 실행한다.
5. `verify` 잡 통과 후 `production` 환경 승인을 진행하고, 완료된 `hanabok-deploy-record-*-final` 아티팩트를 보존한다.
6. 배포된 사이트의 `/#updates` 화면에서 `deploy-record.json`을 불러와 `main` 병합 조합과 운영 배포 조합이 일치하는지 확인한다.

## 5. 장애 시 복구 절차 (AT-14, AT-17)

1. 실패한 실행의 `deploy-record.json`(`status: DEPLOY_FAILED`)을 내려받는다.
2. 격리 롤백 후보를 생성한다(Firestore 규칙·색인·운영 DB는 절대 포함되지 않는다):
   ```powershell
   python -m scripts.hanabok.prepare_rollback --from-record deploy-record.json --output rollback-candidate
   ```
3. 복구 대상 커밋으로 복구 PR을 검증·병합한 뒤, `hanabok-deploy.yml`에 `rollback_of`를 입력해 승인 배포한다.
