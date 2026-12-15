# Cloudflare Pages 배포 가이드 (`CLOUDFLARE_DEPLOY.md`)

## 현재 Workers 공개 체험

- [새 결재 상신](https://saenuree3.kim130727.workers.dev/#approvals-new)을 열어 체험 계정으로 로그인한다. 혼자 시험할 때는 결재자에서 본인 번호를 선택한다. 두 사람이 시험할 때는 상대방도 별도 브라우저에서 전자결재를 열고 상단에 나온 체험 번호를 알려 준다. 기안자는 참여자 새로고침을 눌러 해당 번호를 선택한다.
- 기안자는 내 기안 문서에서, 처리자는 결재 대기에서 문서를 연다. 수신자는 승인 완료 후 수신/열람에서 확인한다. 다른 브라우저의 변경은 결재함 새로고침으로 확인한다. 참여자 목록은 최근 7일간 접속한 최대 100명과 본인이며 결재함은 진행 중인 문서를 우선해 최대 150건을 표시한다.
- 가상 정보만 사용한다. 테스트용 계정의 로컬 데이터, 원본 문서 및 첨부파일은 다른 브라우저로 전송하지 않는다. 결재 제목과 본문은 선택한 참여자에게 공유된다.
- 배포 대상은 `saenuree3` Worker다. 기존 Worker Secret `STUDIO_DATABASE_URL`을 유지하고 `--var STUDIO_MAIN_SHA:<검증한 main 커밋>`을 갱신한다. 아래의 별도 Django 서버 연결 예시는 이 체험 배포에 적용하지 않는다.

## 1. 아키텍처 구성 (초기 비용 \$0)
- **프론트엔드 (Cloudflare Pages)**: `frontend/` 정적 빌드(`dist/`) 배포 — 첫 화면은 **교회 SNS 최신 배포순 피드**(`PublicChurchHome`), 로그인 시 내부 업무 공간(`Church Workspace`) 진입.
- **백엔드 (기존 Django 서버 `backend/`)**: 로컬 스토리지(`LocalStorageAdapter`) 기본 사용, Google Drive는 추후 필요 시 `GOOGLE_DRIVE_ENABLED=true`로 활성화.

## 2. Cloudflare Workers (Static Assets) 또는 Pages 대시보드 설정
1. Cloudflare Dashboard → **Workers & Pages** → Git 저장소 연결
2. **Build settings** (중요: 반드시 `frontend`에서 `npm run build`를 실행해 `dist/`를 배포해야 함):
   - **Root directory (경로)**: `frontend`
   - **Build command**: `npm run build`
   - **Deploy command (Workers인 경우)**: `npx wrangler deploy` (`frontend/wrangler.jsonc`가 `./dist`를 자동 지정)
   - **Build output directory (Pages인 경우)**: `dist`
   - **Node version** (Environment variable): `NODE_VERSION = 20`
3. **Environment variables (Production)**:
   - `VITE_API_BASE_URL`: 운영 Django API 주소 (예: `https://saenuree3.duckdns.org`)
   - `VITE_STORAGE_MODE`: `local`

## 3. Django 백엔드 (`backend/.env`) 설정
Cloudflare Pages 도메인이 결정되면(예: `https://saenuree3.pages.dev`) Django 서버 `.env`에 아래 항목을 추가하고 재시작한다:
```dotenv
DJANGO_SETTINGS_MODULE=config.settings.prod
SECRET_KEY=<강력한_랜덤_시크릿키>
FRONTEND_ORIGINS=https://saenuree3.pages.dev
CROSS_SITE_COOKIES=true
GOOGLE_DRIVE_ENABLED=false
```

## 4. 포함된 Cloudflare Pages 설정 파일
- `frontend/public/_redirects`: SPA 라우팅(`/* /index.html 200`)
- `frontend/public/_headers`: 보안 헤더(`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`) 및 정적 자산 장기 캐시
- `backend/workspace/cors_middleware.py`: `FRONTEND_ORIGINS` 기반 CORS/Credentials/CSRF 허용
