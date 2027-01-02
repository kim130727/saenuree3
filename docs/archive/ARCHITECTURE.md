# Hanabok Workspace 시스템 아키텍처

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

> **이전 설계 기록** · 기존 서버 연결과 업무 기능을 중단했다. 이 문서의 서버 실행·배포 절차는 현재 적용하지 않는다. [현재 실행 방법](../../README.md)

## 1. 아키텍처 전략: 모듈형 모놀리스 (Modular Monolith)

기존 `eapproval` Django 프로젝트를 폐기하지 않고, 동일한 인증·세션·데이터베이스를 공유하는 **모듈형 모놀리스** 구조로 확장한다. 초기 단계에서 마이크로서비스를 도입하지 않아 운영 비용과 장애 지점을 최소화한다.

```mermaid
flowchart TB
    subgraph Client["Frontend (React + TypeScript + Vite + Tailwind)"]
        UI["Workspace Shell (사이드바, 대시보드, 모바일 반응형)"]
        FormEngine["Hanabok Forms (JSON Schema 동적 입력폼)"]
        OfficeHost["Office Adapter Host (Lazy-loaded)"]
        Rhwp["@rhwp/editor (WASM, HWP/HWPX)"]
        OfficeOther["OOXML / Univer / PptxGenJS (Phase 5-6)"]
        UI --> FormEngine
        UI --> OfficeHost
        OfficeHost -.lazy.-> Rhwp
        OfficeHost -.lazy.-> OfficeOther
    end

    subgraph Backend["Backend (Django 5.2 Modular Monolith - eapproval/)"]
        Auth["accounts (기존 User, Profile, Group/CHAIR)"]
        Approval["approvals (기존 Document, DocumentLine, Attachment)"]
        Workspace["workspace (신규: 조직, 저장소, 문서, 템플릿, 사역, 감사로그)"]
        StorageAdapter["Storage Adapter (LocalDev / GoogleDrive)"]
        API["REST JSON API (/api/v1/...)"]
        API --> Auth
        API --> Approval
        API --> Workspace
        Workspace --> StorageAdapter
    end

    subgraph Storage["데이터 & 파일 저장소"]
        DB[("PostgreSQL (운영) / SQLite (로컬)")]
        GDrive["Google Drive API (원본 파일)"]
        LocalFS["Local Storage (개발/테스트 및 기존 첨부)"]
    end

    Client <-->|"Session Cookie + CSRF / JSON API"| API
    Backend --> DB
    StorageAdapter --> GDrive
    StorageAdapter --> LocalFS
```

## 2. 모듈별 책임 경계

| 모듈 | 위치 | 핵심 책임 |
|---|---|---|
| **Hanabok Approval (기존)** | `eapproval/approvals/` | 기안·협의·순차결재·수신·반려·회수·재기안·첨부 ZIP/CSV |
| **Accounts (기존)** | `eapproval/accounts/` | 로그인, 회원가입, 프로필, 교육 수료, `CHAIR` 그룹 동기화 |
| **Hanabok Admin & Core** | `eapproval/workspace/` | `Church`, `Department`, `DepartmentMembership`, 역할/부서 권한, `AuditLog` |
| **Hanabok Drive** | `eapproval/workspace/storage/` | `StorageAdapter` 추상화, `LocalStorageAdapter`, `GoogleDriveAdapter`, 토큰 암호화 |
| **Hanabok Office** | `frontend/src/adapters/office/` | `OfficeAdapter` 인터페이스, `rhwp` WASM 지연 로딩, 자동 저장·충돌 감지 |
| **Hanabok Forms** | `eapproval/workspace/` + `frontend/` | `DocumentTemplate`, `TemplateVersion`, `TemplateField`, `DocumentSubmission` |
| **Worship Studio** | Phase 6 (`workspace` 하위 또는 `worship` 앱) | 설교·예배 순서·찬양·주보·PPTX 생성 (송출 제외) |
| **Hanabok Data** | Phase 7 | 승인 데이터 기반 검색·집계·예산/지출 분석·보고서 자동 생성 |
| **Hanabok AI & MCP** | Phase 8 | 선택적 AI 초안/요약 및 서버 권한 검증을 거치는 MCP 도구 |

## 3. 인증 및 권한 원칙

1. **기존 Django 세션 인증 우선**: 프론트엔드 SPA와 기존 Django 템플릿 화면(`/approvals/...`)이 동일한 세션 쿠키와 CSRF 보호를 공유한다.
2. **서버 측 권한 강제**: 모든 API 엔드포인트에서 `request.user`, `User.groups`, `DepartmentMembership`, 문서 소유권 및 공개 범위를 검증한다. `Profile.role`은 표시용 캐시로만 사용한다.
3. **기존 전자결재와 오피스 문서 분리**: `approvals.Document`와 `workspace.OfficeDocument`는 별도 모델로 유지하고 외래키 연결(`approval_document`) 및 상신 시점 스냅샷(해시/버전/입력값)으로 결합한다.

## 4. 비원자적 저장(DB ↔ Google Drive) 안정성 설계

DB 트랜잭션과 Google Drive 파일 업로드는 하나의 원자적 트랜잭션이 될 수 없다.
- 저장 상태 머신: `SYNCED`, `PENDING_SYNC`, `SYNC_FAILED`, `CONFLICT`
- `content_sha256` + `remote_etag`/`remote_modified_time`으로 원격 수정 충돌 감지
- 저장 실패 시 로컬 임시 작업본 및 재시도 큐 유지
