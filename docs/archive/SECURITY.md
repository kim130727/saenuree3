# 보안 및 개인정보 보호 정책 (`SECURITY.md`)

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

## 1. 인증·세션·권한
- 모든 API는 Django 세션 인증 + CSRF 보호 + 서버 측 RBAC/객체 권한 검사를 강제한다.
- 권한 없는 사용자가 문서 ID/파일 ID를 직접 호출하더라도 403/404로 차단한다.
- `Profile.role` 단독 권한 판단 금지 (`User.groups` + `DepartmentMembership` + `is_superuser` 기준).

## 2. 파일 및 저장소 보안
- 파일 확장자·MIME·크기 제한 검증, 경로 순회(`..`) 차단.
- Google OAuth `state` + PKCE 검증 및 서버 측 토큰 암호화 저장.
- `rhwp` WASM/iframe 샌드박스 속성 및 CSP 검토.

## 3. 감사 로그 및 민감정보
- 문서 생성/수정/삭제/다운로드, 권한 변경, 저장소 연결/해제, 결재 상신은 `AuditLog`에 기록한다.
- 상담 자료, 기도 제목, 재정 정보, 성도 개인정보는 접근 권한과 외부 AI 전송 제한을 별도 적용한다.
- 비밀번호, `.env`, OAuth Secret은 절대 Git에 커밋하지 않는다.
