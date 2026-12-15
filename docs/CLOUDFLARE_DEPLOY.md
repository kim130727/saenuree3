# Cloudflare Workers와 Render Django 연동

홈페이지는 https://saenuree3.kim130727.workers.dev 에서 제공한다. `frontend/worker/django.mjs`는 API, 회원, 전자결재, 관리자, 정적 파일 및 미디어 요청을 https://saenuree3.onrender.com 으로 전달한다. 정적 프론트엔드는 Workers의 ASSETS 바인딩으로 제공한다. 루트와 frontend의 Wrangler 설정은 같은 Worker를 가리킨다.

## 적용 순서

1. Render에서 `DJANGO_SETTINGS_MODULE=config.settings.prod`, 안전한 `SECRET_KEY`, 교회 PostgreSQL의 `DATABASE_URL`을 확인한다. DB 주소와 비밀값은 프론트엔드에 포함하지 않는다. Django 정적 파일과 기존 미디어가 서비스되는지 확인한다.
2. 운영 DB 백업과 명시적 승인 후 Django 마이그레이션 계획을 확인한다. `workspace.0005_database_storage`는 신규 업무 문서 원본 테이블을 추가한다. 기존 로컬 파일과 과거 회원 첨부 파일은 그대로 보존한다.
3. 승인 후 Django를 먼저 반영하고 `/api/v1/me/`에서 JSON과 CSRF 쿠키를 확인한다. 이후 Worker를 반영한다. Git 연동 자동 배포가 켜져 있으면 두 서비스의 배포 순서를 미리 확인한다.
4. Workers 주소에서 세션 조회, 가입, 로그인, 문서 저장 및 재열람, 결재함과 로그아웃을 확인한다. 기존 Worker 세션은 Django 로그인으로 갱신해야 한다. 이전 체험 데이터의 자동 이전 또는 삭제는 수행하지 않는다.

## 로컬 검증

격리된 개발 DB로 Django를 실행한다. Vite는 기본적으로 127.0.0.1의 8000번 포트를 사용한다. 다른 포트를 쓰면 `DJANGO_DEV_ORIGIN`을 설정한다. `frontend`에서 `npm test`와 `npm run build`를 실행한다. PostgreSQL 저장 검증에는 별도 로컬 PostgreSQL을 사용한다. Django의 manage.py test는 별도의 SQLite 테스트 DB를 사용한다.
