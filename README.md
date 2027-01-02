# Hanabok Workspace (교회 통합 사역 플랫폼)

[기술 문서](docs/README.md) · [향후 개발](todo/README.md)

과거 설계 자료 · [**하나복 통합 개발 기획안**](docs/archive/HANABOK_PLAN.md) · [저장소별 첫 개발 지침](docs/archive/HANABOK_ARCHITECTURE.md) · [API 규격](docs/archive/HANABOK_API_CONTRACTS.md) · [버전 관리와 로컬 검사](docs/HANABOK_VERSION_POLICY.md)

현재 웹 앱은 **새누리3교회 독립 공개 홈페이지**를 제공합니다. 교회 소개와 문의처는 로그인 없이 이용할 수 있으며, Office·ERP·Members 통합 업무 기능은 플러그인 조립 방식을 폐기하고 **하나복 공용 멀티테넌트 웹앱(`hanabok-os`)**으로 전환했습니다. 홈페이지 상단의 `하나복 업무 포털` 링크(`VITE_HANABOK_APP_URL`)를 통해 새누리3교회 전용 DB(Firebase)와 비공개 Storage(Backblaze B2)에 연결됩니다.

## 개발 구조

- `frontend/src/main.tsx`에서 공개 홈을 시작한다. 업무 화면 소스와 인터페이스는 후속 개발용이며 현재 배포 번들에서 제외한다.
- `frontend/worker/static.mjs`는 정적 자산을 제공한다. 기존 업무 API에 대한 요청은 외부로 전달하지 않는다.
- [Firebase 설정과 Firestore 규칙](docs/HANABOK_FIRESTORE.md)은 호스트에서 관리한다. 운영 데이터는 이관하지 않았다.
- `backend/`에 남은 기존 첨부·이미지 파일은 보존 자료다. 웹에 게시하거나 테스트 데이터로 사용하지 않는다.

## 로컬 실행

```powershell
cd frontend
npm.cmd ci --ignore-scripts
npm.cmd test
npm.cmd run build
npm.cmd run dev
```

이전 백엔드 및 배포 기록은 과거 설계 자료다. 현재 실행 기준은 이 문서와 [버전 정책](docs/HANABOK_VERSION_POLICY.md)을 따른다.

## 주요 문서

- [초기 프로젝트 비전](docs/archive/PROJECT_VISION.md)
- [이전 시스템 아키텍처](docs/archive/ARCHITECTURE.md)
- [오픈소스 참조 목록](docs/OPEN_SOURCE_REFERENCES.md)
- [Firestore 데이터 경로](docs/HANABOK_FIRESTORE.md)
- [개발 로드맵](todo/ROADMAP.md)
- [아키텍처 결정 기록 (ADR)](docs/DECISIONS.md)
