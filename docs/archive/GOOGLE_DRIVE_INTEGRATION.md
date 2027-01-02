# Google Drive 연동 설계 (`GOOGLE_DRIVE_INTEGRATION.md`)

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

## 1. 권한 최소화 및 계정 분리
- **로그인과 Drive 권한 분리**: 기본 로그인은 기존 Django 인증을 사용하며, Google Drive는 사용자가 명시적으로 연결할 때만 OAuth 2.0(PKCE + state 검증)으로 인가한다.
- **최소 스코프**: 기본 스코프는 `https://www.googleapis.com/auth/drive.file`을 우선 사용한다.
  - 주의: `drive.file`은 앱이 생성했거나 사용자가 Google Picker로 명시적으로 선택한 파일만 접근 가능하다. 폴더를 선택했다고 해서 해당 폴더의 모든 기존 하위 파일에 자동 접근된다고 가정하지 않는다.
- **공식 자료 소유권 분리**: 개인 계정에 교회 공식 문서가 종속되지 않도록 Google Workspace 공유 드라이브 또는 교회 공식 관리 계정 기반 공유 폴더를 사용한다.

## 2. 토큰 보안
- OAuth Access Token / Refresh Token은 서버 DB 저장 시 대칭 암호화(Fernet / 환경변수 키 기반)를 적용하며, 평문 로깅 및 클라이언트 노출을 금지한다.
- 연결 해제 시 Google OAuth Revoke 엔드포인트 호출 및 로컬 토큰 즉시 폐기.

## 3. 비원자적 저장 및 충돌 복구
- DB 저장과 Drive 업로드 사이 실패 시 `sync_status=SYNC_FAILED` 기록 및 로컬 복구본 유지.
- 업로드 전 원격 `modifiedTime`/`md5Checksum` 비교로 충돌(`CONFLICT`) 감지 후 사용자에게 덮어쓰기/사본 저장 선택 제공.
