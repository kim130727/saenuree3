# Cloudflare Pages 배포 가이드 (`CLOUDFLARE_DEPLOY.md`)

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
