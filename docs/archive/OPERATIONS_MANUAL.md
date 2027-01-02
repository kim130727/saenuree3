# Hanabok Workspace 운영 및 배포 매뉴얼 (`OPERATIONS_MANUAL.md`)

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

## 1. 로컬 개발 환경 실행

### 백엔드 (Django)
> 운영 DB가 아닌 개발/테스트 환경에서만 `migrate`를 실행하며, 실행 전 반드시 백업합니다.

```powershell
# 1) 기존 DB 및 첨부 백업
.\scripts\backup_eapproval.ps1

# 2) 마이그레이션 및 서버 실행
cd backend
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py runserver
```

### 프론트엔드 (React + Vite)
```powershell
cd frontend
npm install
npm run dev
```
- 브라우저에서 `http://localhost:5173` 접속 → 기존 `eapproval` 아이디/비밀번호로 로그인.

## 2. PostgreSQL 전환 (스테이징/운영)
1. `.env`에 아래 환경변수 설정 (Git 커밋 금지):
   ```dotenv
   DB_ENGINE=postgresql
   DB_NAME=church_workspace
   DB_USER=postgres
   DB_PASSWORD=<강력한_비밀번호>
   DB_HOST=127.0.0.1
   DB_PORT=5432
   ```
2. `manage.py migrate` 실행 시 모든 `JSONField`가 PostgreSQL `JSONB`로 자동 생성됨.

## 3. Google Drive OAuth 및 선택적 AI 설정
- Google Cloud Console에서 OAuth 2.0 클라이언트 생성 후 최소 스코프(`https://www.googleapis.com/auth/drive.file`)로 설정.
- 환경변수: `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`.
- AI/MCP 기능은 기본 비활성(`CHURCH_AI_ENABLED=false`)이며, 활성화하더라도 개인정보(`pii_masker.py`) 마스킹 및 고권한 결재 자율 실행 차단이 서버 측에서 강제됨.

## 4. 백업 및 복구
- **SQLite 백업**: `.\scripts\backup_eapproval.ps1` → `backups/eapproval_backup_YYYYMMDD_HHMMSS.zip` 생성.
- **PostgreSQL 백업**: `pg_dump -Fc church_workspace > backup.dump`
- **복구 테스트**: 별도 테스트 디렉터리에서 압축 해제 후 `manage.py check` 및 회귀 테스트 실행.

## 5. 배포 전 보안 체크리스트
- [ ] `DEBUG=False`, `SECRET_KEY` 환경변수 분리
- [ ] HTTPS 적용 및 `SESSION_COOKIE_SECURE=True`, `CSRF_COOKIE_SECURE=True`
- [ ] `manage.py test accounts approvals workspace -v 2` 전체 통과
- [ ] `frontend` `npm run build` 통과
- [ ] `.env`, 비밀번호, OAuth Secret이 Git에 포함되지 않았는지 `git status` 확인
