# 배포 및 운영 전략 (`DEPLOYMENT.md`)

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

> **이전 설계 기록** · 기존 서버 연결과 업무 기능을 중단했다. 이 문서의 서버 실행·배포 절차는 현재 적용하지 않는다. [현재 실행 방법](../../README.md)

## 1. 기존 운영 환경 확인 결과
- 기존 `eapproval/config/settings/prod.py` 기준: EC2 (`saenuree3.duckdns.org`, `54.116.98.10`), Gunicorn + Django 5.2, PostgreSQL/SQLite 선택 지원 (`DB_ENGINE` 환경변수).
- 운영 배포 전 반드시 `SECRET_KEY`를 환경변수로 분리하고, HTTPS 및 `SECURE_SSL_REDIRECT`/`SESSION_COOKIE_SECURE`/`CSRF_COOKIE_SECURE`를 활성화해야 한다.

## 2. 백업 및 안전한 마이그레이션 절차
1. 운영 DB 마이그레이션 및 배포는 **사용자 명시적 승인 없이 실행하지 않는다.**
2. 변경 전 기존 DB(`db.sqlite3` 또는 PostgreSQL `pg_dump`)와 `media/attachments/` 전체 백업을 수행한다.
3. 별도 스테이징 환경에서 `python manage.py check --deploy`와 전체 회귀 테스트를 통과한 뒤 반영한다.

## 3. 프론트엔드 배포 옵션
- **옵션 A (단일 서버 통합)**: `frontend/dist`를 Django `STATICFILES`로 서빙 (초기 운영 비용 0원 추가).
- **옵션 B (정적 CDN 분리)**: Cloudflare Pages(무료 티어) 배포 + 기존 Django API 도메인 연결.
