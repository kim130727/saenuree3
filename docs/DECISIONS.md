# 아키텍처 결정 기록 (`DECISIONS.md` — ADR)

## ADR-001: 기존 `eapproval` Django 프로젝트를 확장하는 모듈형 모놀리스 채택
- **날짜**: 2026-12-13
- **상태**: 채택됨 (Accepted)
- **맥락**: 기존 새누리3교회 전자결재(`eapproval`)는 Django 5.2, `accounts.Profile`, `approvals.Document`/`DocumentLine`/`Attachment`로 운영 중이며 기존 데이터·권한·URL을 보존해야 한다.
- **결정**: 별도 백엔드를 새로 만들지 않고 `eapproval/` 내부에 `workspace` Django 앱을 추가하는 모듈형 모놀리스로 구축한다. 프론트엔드는 `frontend/`(React + TypeScript + Vite)로 분리하고 Django 세션/CSRF 기반 `/api/v1/...` JSON API로 통신한다.
- **근거**: 인증/세션 중복 제거, 운영 비용 0원 증가, 기존 결재 도메인 로직(`approvals/services.py`) 직접 재사용.

## ADR-002: `approvals.Document`와 `workspace.OfficeDocument` 모델 분리
- **날짜**: 2026-12-13
- **상태**: 채택됨 (Accepted)
- **맥락**: 오피스 문서는 임시 작성·버전 관리·드라이브 동기화가 필요하고, 전자결재 문서는 상신·협의·순차결재·반려·완료 상태 머신을 가진다.
- **결정**: 두 모델을 무리하게 통합하지 않고, `OfficeDocument.approval_document` 외래키와 `DocumentRevision(is_approval_snapshot=True)` 스냅샷으로 느슨하게 결합한다.
- **근거**: 기존 `approvals` 테이블 무변경 보장, 결재 진행 중 원본 문서가 수정되어도 승인 대상 스냅샷 불변성 유지.

## ADR-003: 한글 편집기 1순위 엔진으로 `@rhwp/editor` (MIT, WASM) 채택
- **날짜**: 2026-12-13
- **상태**: 채택됨 (Accepted)
- **맥락**: 한국 교회 공식 양식은 대부분 HWP/HWPX이며, 서버 비용 없이 웹에서 누름틀 필드(`GetFieldList`, `PutFieldText`)를 지원해야 한다.
- **결정**: npm 공식 패키지 `@rhwp/editor`(0.9.2, MIT) 및 `@rhwp/core`(0.9.2, MIT)를 `OfficeAdapter` 뒤에서 동적 로딩(lazy loading)한다.
- **근거**: MIT 라이선스, 브라우저 WASM 실행으로 서버 비용 0원, 한컴 호환 필드 API 지원 확인.

## ADR-004: 저장소 추상화(`StorageAdapter`) 및 최소 OAuth 권한(`drive.file`) 원칙
- **날짜**: 2026-12-13
- **상태**: 채택됨 (Accepted)
- **맥락**: 운영에서는 Google Drive를 기본 저장소로 쓰되, 개발/테스트 및 향후 OneDrive/Nextcloud/S3 확장이 가능해야 한다.
- **결정**: `workspace/storage/base.py`에 공통 `StorageAdapter` 인터페이스(`list`, `get`, `create`, `update`, `move`, `download`, `delete`, `get_metadata`, `get_version`)를 정의하고, Phase 1에서는 `LocalStorageAdapter`(개발/테스트)와 `GoogleDriveAdapter`(OAuth 연결 메타데이터 및 API 클라이언트 골격)를 구현한다.
- **근거**: Google Drive 종속성 방지, 로컬 환경에서 외부 결제/계정 없이 완전한 E2E 테스트 가능.

## ADR-005: ONLYOFFICE(AGPL) 및 OpenLP(GPL) 라이선스 격리
- **날짜**: 2026-12-13
- **상태**: 채택됨 (Accepted)
- **결정**: ONLYOFFICE DocumentServer(AGPL v3)는 초기 미설치·어댑터 대안으로만 유지하고, OpenLP(GPL v3+)는 소스 코드를 일절 복제하지 않고 예배 자료 개념 참고에만 사용한다.
