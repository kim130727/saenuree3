# Hanabok Workspace (교회 통합 사역 플랫폼)

[**하나복 통합 개발 기획안**](docs/HANABOK_PLAN.md) · [저장소별 첫 개발 지침](docs/HANABOK_ARCHITECTURE.md) · [API 규격](docs/HANABOK_API_CONTRACTS.md) · [버전 관리와 로컬 검사](docs/HANABOK_VERSION_POLICY.md)

기존 새누리3교회 Django 전자결재 시스템(`eapproval`)을 보존·확장하여 구축하는 한국 교회 특화 웹 기반 통합 업무 및 사역 플랫폼입니다.

## 핵심 모듈

- **Hanabok Office**: 한글(HWP/HWPX, `rhwp` 기반) 및 오피스 문서 웹 편집 (Phase 2 / Phase 5)
- [**Hanabok ERP**](docs/CHURCH_ERP_CHMS_PLAN.md) — 재정·예산 관리 및 지출결의
- [**Hanabok Design**](docs/CHURCH_DESIGN.md) — 공통 화면 디자인 및 로고 사용 기준
- [**Hanabok Community**](docs/CHURCH_COMMUNITY.md) — 성도 참여와 공동체 서비스
- **Hanabok Drive**: Google Drive 기반 개인/부서 파일 관리 및 Storage Adapter 추상화 (Phase 1+)
- **Hanabok Forms**: 템플릿 등록, JSON Schema 동적 입력폼, 데이터 바인딩 (Phase 3)
- **Hanabok Approval**: 기존 `eapproval` 전자결재 시스템 보존 및 통합 (Phase 1 / Phase 4)
- **Worship Studio**: 설교·예배 순서·찬양·주보·PPTX 자료 관리 (실시간 화면 송출 제외, Phase 6)
- **Hanabok Data**: 구조화 사역 데이터 검색·집계·보고서 생성 (Phase 7)
- **Hanabok Admin**: 교회·부서·조직·권한·일정 관리 (Phase 1+)
- **Hanabok AI & MCP**: 선택적 AI 문서 작성 및 교회 전용 MCP 도구 (Phase 8)

## 디렉터리 구조

```text
saenuree3/
├── AGENTS.md                 # AI 에이전트 및 개발자 작업 지침
├── CHANGELOG.md              # 변경 이력
├── docs/                     # 설계·아키텍처·오픈소스 참조·운영 문서
├── backend/                  # 통합 Django 백엔드 (accounts, approvals, workspace)
├── frontend/                 # React + TypeScript + Vite + Tailwind Workspace UI
└── scripts/                  # 백업 스크립트
```

## 로컬 실행 방법

### 1. 백엔드 (Django)

```powershell
cd backend
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py runserver
```

### 2. 프론트엔드 (React + Vite)

```powershell
cd frontend
npm install
npm run dev
```

### 3. 테스트 실행

```powershell
# Django 회귀 및 통합 테스트
cd backend
.\.venv\Scripts\python.exe manage.py test accounts approvals workspace -v 2

# 프론트엔드 빌드 검증
cd frontend
npm run build
```

## 주요 문서

- [프로젝트 비전](docs/PROJECT_VISION.md)
- [시스템 아키텍처](docs/ARCHITECTURE.md)
- [오픈소스 참조 목록](docs/OPEN_SOURCE_REFERENCES.md)
- [데이터베이스 설계](docs/DATABASE_SCHEMA.md)
- [개발 로드맵](docs/ROADMAP.md)
- [아키텍처 결정 기록 (ADR)](docs/DECISIONS.md)
