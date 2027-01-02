# 데이터베이스 설계 (`DATABASE_SCHEMA.md`)

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

> **이전 설계 기록** · 기존 서버 연결과 업무 기능을 중단했다. 이 문서의 서버 실행·배포 절차는 현재 적용하지 않는다. [현재 실행 방법](../../README.md)

## 1. 설계 원칙

1. **기존 모델 보존**: `accounts.Profile`, `approvals.Document`, `approvals.DocumentLine`, `approvals.Attachment`는 기존 테이블과 컬럼을 그대로 유지한다.
2. **DB = 메타데이터 + 구조화 데이터**: 문서 바이너리 원본은 Google Drive(또는 개발용 로컬 스토리지)에 저장하고, DB에는 위치·버전·해시·권한·구조화 입력값을 저장한다.
3. **하이브리드 스키마**:
   - 공통 필터/검색 컬럼(제목, 부서, 작성자, 상태, 일자, 금액 등)은 정규화 컬럼으로 관리
   - 템플릿별 가변 입력값은 `JSONField` (PostgreSQL `JSONB`)로 관리하여 템플릿 추가 시 마이그레이션 불필요
4. **금액 정확성**: 부동소수점(`float`) 금지, `DecimalField` 또는 원 단위 정수(`BigIntegerField`) 사용.
5. **버전 불변성**: 모든 `DocumentSubmission`은 특정 `TemplateVersion`에 연결되어 템플릿 수정 후에도 과거 기록 보존.

## 2. ERD 개요

```mermaid
erDiagram
    User ||--|| Profile : has
    User ||--o{ DepartmentMembership : belongs_to
    Church ||--o{ Department : has
    Department ||--o{ DepartmentMembership : contains

    User ||--o{ StorageConnection : owns
    Department ||--o{ StorageFolder : defaults
    StorageConnection ||--o{ StorageFolder : contains

    OfficeDocument }o--|| User : created_by
    OfficeDocument }o--o| Department : belongs_to
    OfficeDocument }o--o| StorageFolder : stored_in
    OfficeDocument }o--o| ApprovalDocument : linked_to
    OfficeDocument ||--o{ DocumentRevision : has

    DocumentTemplate ||--o{ TemplateVersion : versions
    TemplateVersion ||--o{ DocumentSubmission : instantiates
    DocumentSubmission }o--o| OfficeDocument : generates
    DocumentSubmission }o--o| ApprovalDocument : submits_to
```

## 3. 단계별 테이블 목록

### Phase 1 (기초 구축 — 즉시 구현)
- `workspace_church`: 교회 기본 정보 (명칭, 슬러그, 로고 경로, 설정 JSON)
- `workspace_department`: 부서/위원회 (교회 FK, 이름, 코드, 상위 부서, 활성 여부)
- `workspace_departmentmembership`: 사용자-부서 소속 및 부서 내 역할 (`ADMIN`, `PASTOR`, `MINISTER`, `CHAIR`, `APPROVER`, `FINANCE`, `MEMBER`, `VIEWER`)
- `workspace_storageconnection`: 저장소 연결 정보 (provider: `local` | `google_drive`, 사용자/교회 소유 구분, 계정 이메일, 암호화 토큰 저장 필드, 연결 상태, 만료 시각)
- `workspace_storagefolder`: 개인/부서/사역 기본 저장 폴더 매핑 (`external_folder_id`, `purpose`, `folder_path`)
- `workspace_officedocument`: 통합 오피스 문서 메타데이터 (`title`, `doc_type`: HWP/HWPX/DOCX/XLSX/PPTX/PDF/MD/TXT, `visibility`: PRIVATE/DEPARTMENT/OFFICIAL, `storage_provider`, `external_file_id`, `content_sha256`, `sync_status`, `version`, `is_starred`, `approval_document` FK)
- `workspace_documentrevision`: 문서 버전 및 승인 스냅샷 (`version_number`, `content_sha256`, `external_revision_id`, `snapshot_json`, `is_approval_snapshot`)
- `workspace_auditlog`: 보안 및 감사 로그 (`actor`, `action`, `target_type`, `target_id`, `ip_address`, `metadata_json`, `created_at`)

### Phase 3 (템플릿 및 구조화 데이터)
- `workspace_documenttemplate`: 공식 템플릿 정의 (이름, 문서유형, 부서, 기본 저장폴더, 결재 필요 여부, 기본 결재선 JSON)
- `workspace_templateversion`: 템플릿 버전, 원본 파일 참조, `schema_json` (JSON Schema), `bindings_json` (누름틀/필드 매핑)
- `workspace_documentsubmission`: 템플릿 입력 데이터 (`data_json`, 정규화 검색 컬럼 `event_date`, `amount_krw`, `participant_count`, `status`, `office_document`, `approval_document`)

### Phase 6 (Worship Studio)
- `workspace_sermon`: 설교 일자, 제목, 설교자, 본문, 시리즈, 태그, 원고 `OfficeDocument` FK
- `workspace_worshipservice` / `workspace_worshiporder` / `workspace_worshipmaterial`: 예배 순서, 찬양, 주보, PPTX 자료
