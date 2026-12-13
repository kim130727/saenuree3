# 오픈소스 참조 저장소 분석 및 관리 문서

> 분석 기준일: 2026-12-13  
> 적용 상태 분류: `CORE`(핵심 의존성), `ADOPTED`(적용 완료), `CANDIDATE`(적용 후보), `REFERENCE`(아키텍처/디자인 참고), `DEFERRED`(개발 보류), `REJECTED`(검토 후 미채택)

## 1. 핵심 프로젝트

### 1.1 eapproval (기존 새누리3교회 전자결재)
- **저장소 URL**: https://github.com/kim130727/eapproval (로컬: `eapproval/`)
- **라이선스**: 내부 프로젝트 (비공개/교회 자체 운영)
- **분석 기준 버전/커밋**: `0441aeb` (`main`, Django 5.2.11, Python >=3.10, `uv`)
- **활용 목적**: 회원/프로필(`accounts.Profile`), `User.groups(CHAIR)` 기반 권한, 전자결재(`Document`, `DocumentLine`, `Attachment`) 도메인 보존 및 확장 기반
- **적용 우선순위**: P0 (최우선)
- **재사용 대상 모듈**: `accounts`, `approvals` 전체 (URL, 모델, `services.py`, `selectors.py`, `permissions.py`)
- **적용 여부**: `CORE` / `ADOPTED`
- **실제 구현 위치**: `eapproval/`
- **성능 영향**: 기준선 (SQLite 로컬 / PostgreSQL 운영 지원)
- **서버 운영 비용**: 기존 EC2(`54.116.98.10`) / Django 환경 유지 가능
- **알려진 문제점**: `Profile.role`은 표시용 캐시이므로 반드시 `User.groups` 및 서버측 권한 함수로 판단해야 함. `config/settings/base.py`의 `SECRET_KEY` 기본값은 운영 환경변수 분리 필요.
- **대체 기술**: 없음 (폐기 금지)
- **업데이트 전략**: 기존 앱 무변경 원칙 하에 신규 앱(`workspace`) 및 API 계층으로 점진 확장

### 1.2 rhwp
- **저장소 URL**: https://github.com/edwardkim/rhwp
- **공식 패키지**: `@rhwp/editor` (`0.9.2`), `@rhwp/core` (`0.9.2`)
- **라이선스**: **MIT License** (상업적 이용·수정·배포 허용, 저작권 고지 의무)
- **분석 기준 버전**: npm `0.9.2` (2026-12-13 확인)
- **활용 목적**: 브라우저 내 HWP/HWPX 파싱, 렌더링, 편집, 저장, PDF/SVG 내보내기, 한컴 호환 필드 API(`GetFieldList`, `GetFieldText`, `PutFieldText`) 기반 템플릿 데이터 바인딩
- **적용 우선순위**: P0 (Phase 2, Phase 3 핵심)
- **재사용 대상 모듈**: `@rhwp/editor` (iframe 기반 웹 에디터 컴포넌트), `@rhwp/core` (WASM 파서/렌더러)
- **적용 여부**: `CORE` / `ADOPTED` (Phase 2 적용 완료)
- **실제 구현 위치**: `frontend/src/adapters/office/rhwpAdapter.ts`, `frontend/src/components/HwpEditorPanel.tsx` (React.lazy + dynamic import)
- **성능 영향**: Rust+WASM 번들 크기가 있으므로 반드시 dynamic `import()`로 한글 문서 열람/편집 시점에만 초기화
- **서버 운영 비용**: 0원 (클라이언트 브라우저 WASM 실행)
- **알려진 문제점**: 복잡한 한글 서식/매크로/특수 표는 실제 교회 양식 복사본으로 사전 Fidelity 검증 필수
- **대체 기술**: 한컴 웹기안기(유료), 서버사이드 변환(서식 손실 큼)
- **업데이트 전략**: npm 공식 패키지 semver 추적 및 어댑터 격리

### 1.3 이음오피스 (IeumOffice)
- **저장소 URL**: https://github.com/pblsketch/ieumoffice
- **라이선스**: **Apache License 2.0** (GenOffice 기반, `LICENSE.txt`/`NOTICE.txt` 고지 의무)
- **분석 기준**: 2026-12-13 GitHub 분석
- **활용 목적**: 통합 오피스 UI/UX(탭 기반 다중 문서), AI 문서 편집 및 PII 마스킹 아키텍처, MCP/CLI 패턴 참고 및 웹 전환 가능 모듈 검토
- **적용 우선순위**: P2 (Phase 5)
- **재사용 대상 모듈**: UI 패턴, IPC→HTTP/Web API 전환 가능 편집기 뷰어/어댑터 구조
- **적용 여부**: `REFERENCE` / `CANDIDATE`
- **실제 구현 위치**: Phase 5에서 웹 포팅 가능 모듈만 선별 도입
- **웹 전환 가능성**: Electron 메인 프로세스·로컬 FS·IPC(`contextIsolation`/`sandbox` + Zod 검증) 의존성이 있으므로 앱 전체 복제는 불가. 렌더러 측 웹 컴포넌트와 어댑터 인터페이스만 선별 참고.
- **성능 영향**: 편집기별 코드 분할 필수
- **서버 운영 비용**: 0원 (브라우저 실행 시)
- **알려진 문제점**: 로컬 구독형 AI(Claude/Codex CLI) 연동 구조는 공용 웹 서버에 적용 금지(보안 원칙)
- **대체 기술**: GenOffice 순수 TS 패키지, ONLYOFFICE DocumentServer, Univer
- **업데이트 전략**: 업스트림 GenOffice와 중복 코드 비교 후 필요한 패키지만 선택

### 1.4 GenOffice
- **저장소 URL**: https://github.com/genspark-ai/genoffice
- **라이선스**: **Apache License 2.0** (단, `ee/` 등 엔터프라이즈 디렉터리는 상용 라이선스 제외 대상)
- **분석 기준**: 2026-12-13 GitHub 분석
- **활용 목적**: Byte-preserving OOXML 패치 아키텍처(`docx-engine`, `pptx-engine`), Tiptap/Univer 기반 편집기 구조, CLI/MCP 설계 참고
- **적용 우선순위**: P2 (Phase 5)
- **재사용 대상 모듈**: `packages/` 하위 순수 TypeScript OOXML 엔진(Apache-2.0 영역에 한함)
- **적용 여부**: `CANDIDATE` / `REFERENCE`
- **웹 전환 가능성**: `packages/` 순수 TS 모듈은 웹 전환 가능성 높음. Sheets용 Rust 사이드카(`calamine`/`IronCalc`)는 데스크톱 의존성이므로 웹에서는 WASM 컴파일 또는 Univer/ExcelJS 대안 검토.
- **서버 운영 비용**: 0원 (클라이언트 실행 시)
- **알려진 문제점**: `ee/` 상용 코드 혼입 주의, 트레이드마크 사용 불가
- **대체 기술**: `docxtemplater`, `exceljs`, `PptxGenJS`, ONLYOFFICE

### 1.5 ONLYOFFICE Docs (DocumentServer)
- **저장소 URL**: https://github.com/ONLYOFFICE/DocumentServer
- **라이선스**: **GNU AGPL v3** (네트워크 서비스 제공 시 소스 공개 의무 주의)
- **활용 목적**: DOCX/XLSX/PPTX 고급 웹 편집 및 실시간 공동 편집의 서버사이드 대안
- **적용 우선순위**: P3 (대안/보완)
- **재사용 대상 모듈**: Document Server API + 저장 콜백 어댑터
- **적용 여부**: `CANDIDATE` (초기 미설치, Office Adapter로 교체 가능 구조만 확보)
- **서버 운영 비용**: 별도 Docker/컨테이너 서버 필요 (RAM 4GB+ 권장), Community Edition 동시 접속(약 20세션) 제한
- **알려진 문제점**: AGPL v3 라이선스 의무, 무거운 서버 리소스
- **대체 기술**: 브라우저 기반 편집기(GenOffice/Univer/rhwp)

### 1.6 Univer
- **저장소 URL**: https://github.com/dream-num/univer
- **라이선스**: **Apache License 2.0** (코어) / 상용 라이선스 (Pro: 실시간 공동편집, 네이티브 XLSX 고급 입출력, 피벗/차트 등)
- **활용 목적**: 웹 기반 스프레드시트, 재정/출석/사역 통계 테이블 편집 및 수식 계산
- **적용 우선순위**: P2 (Phase 5 / Phase 7)
- **재사용 대상 모듈**: Apache-2.0 오픈소스 코어(Sheets 캔버스 렌더러 + 수식 엔진)
- **적용 여부**: `CANDIDATE`
- **알려진 문제점**: 네이티브 `.xlsx` 고급 라운드트립과 실시간 협업은 유료 Pro 기능 → 무료 범위에서는 `exceljs`로 `.xlsx` 입출력을 보완하는 하이브리드 전략 권장
- **대체 기술**: `exceljs` + `TanStack Table`

### 1.7 PptxGenJS
- **저장소 URL**: https://github.com/gitbrent/PptxGenJS
- **라이선스**: **MIT License** (`pptxgenjs@4.0.1` 확인)
- **활용 목적**: 설교 원고·성경 본문·예배 순서·연간 사역보고 PPTX 자동 생성
- **적용 우선순위**: P1 (Phase 6 / Phase 7)
- **재사용 대상 모듈**: `pptxgenjs` npm 공식 패키지
- **적용 여부**: `ADOPTED` (Phase 6/7 적용 완료 — 동적 `import("pptxgenjs")`)
- **성능 영향**: 클라이언트 브라우저에서 직접 PPTX 생성 가능 (서버 부하 0)
- **대체 기술**: `python-pptx` (서버사이드 생성 필요 시)

### 1.8 OpenLP
- **저장소 URL**: https://gitlab.com/openlp/openlp (공식: https://openlp.org/)
- **라이선스**: **GNU GPL v3 or later** (강한 카피레프트 — 소스 직접 복제/결합 금지)
- **활용 목적**: 예배 순서, 성경 본문, 찬양 데이터 모델링 및 분류 체계 **개념 참고**
- **적용 우선순위**: P3
- **적용 여부**: `DEFERRED` / `REFERENCE` (실시간 예배 화면 송출 및 방송 제어 기능은 명시적 개발 보류)
- **라이선스 준수 의무**: 소스코드 직접 사용 금지, 데이터 모델 개념만 독자 설계

---

## 2. 템플릿·동적 입력폼·백엔드·UI·확장 라이브러리 요약

| 프로젝트 | 저장소 | 라이선스 | 용도 | 상태 | 비고 |
|---|---|---|---|---|---|
| react-jsonschema-form (RJSF) | `rjsf-team/react-jsonschema-form` | Apache-2.0 | JSON Schema 기반 동적 입력폼 | `CANDIDATE` | Phase 3 1순위 검토 (React/Tailwind 호환) |
| JSON Forms | `eclipsesource/jsonforms` | MIT | JSON Schema + UI Schema 폼 | `REFERENCE` | RJSF와 비교 후 택1 |
| Formily | `alibaba/formily` | MIT | 고성능 동적 폼 | `REFERENCE` | 복잡도 높아 보류 |
| docxtemplater | `open-xml-templating/docxtemplater` | MIT (유료 모듈 별도) | DOCX 템플릿 바인딩 | `CANDIDATE` | 무료 코어 기능 범위 내 활용 |
| ExcelJS | `exceljs/exceljs` | MIT | XLSX 읽기/쓰기/내보내기 | `ADOPTED` | Phase 5 `SpreadsheetPanel` · Phase 7 연간보고서 XLSX |
| pdf-lib | `Hopding/pdf-lib` | MIT | 브라우저 PDF 생성/병합/검사 | `ADOPTED` | Phase 5 `PdfPreviewPanel` (지연 로딩) |
| google-api-python-client | `googleapis/google-api-python-client` | Apache-2.0 | Google Drive API 연동 | `CANDIDATE` | Phase 1+ Google Drive Adapter |
| Django REST Framework | `encode/django-rest-framework` | BSD-3-Clause | REST API 백엔드 | `CORE` | Phase 1 도입 또는 Django JSON API 병행 |
| django-allauth | `pennersr/django-allauth` | MIT | Google OAuth 2.0 / OIDC | `CANDIDATE` | 기존 Django User 연결 시 검토 |
| TanStack Table | `TanStack/table` | MIT | 사역 데이터/결재 테이블 | `CANDIDATE` | Phase 1/7 |
| Apache ECharts | `apache/echarts` | Apache-2.0 | 사역·재정 통계 차트 | `CANDIDATE` | Phase 7 |
| shadcn/ui | `shadcn-ui/ui` | MIT | 반응형 UI 컴포넌트 | `CORE` | Tailwind CSS 기반 디자인 시스템 |
| FullCalendar | `fullcalendar/fullcalendar` | MIT (Premium 유료) | 교회·사역 일정 관리 | `CANDIDATE` | 무료 표준 뷰만 사용 |
| Yjs | `yjs/yjs` | MIT | 실시간 공동편집 CRDT | `DEFERRED` | 초기 범위 제외 (충돌 감지 우선) |
| MCP TypeScript SDK | `modelcontextprotocol/typescript-sdk` | MIT | 교회 전용 MCP 서버 | `CANDIDATE` | Phase 8 |

---

## 3. v1.1 확장 참조 저장소 (11개 추가 — 총 34개 관리)

| 프로젝트 | 저장소 | 라이선스 | 용도 | 상태 | 비고 |
|---|---|---|---|---|---|
| Wagtail | `wagtail/wagtail` | BSD-3-Clause | Django CMS 검토 | `REFERENCE` | 초기에는 경량 Django CMS(`HomePageSection`) 우선 구현, 대형 멀티사이트 필요 시 검토 |
| Tiptap | `ueberdosis/tiptap` | MIT (Pro 확장 별도) | 리치 텍스트 편집기 | `CANDIDATE` | 공지/주보 리치 편집 확장 후보 |
| DOMPurify | `cure53/DOMPurify` | Apache-2.0 / MPL-2.0 | HTML 전자주보 XSS 정제 | `ADOPTED` | `BulletinViewer` 공개 HTML 이중 방어 |
| qrcode.react | `zpao/qrcode.react` | ISC | 전자주보 QR코드 생성 | `ADOPTED` | 공개 전자주보 QR 공유 |
| react-youtube | `tjallingt/react-youtube` | MIT | YouTube IFrame 플레이어 | `CANDIDATE` | 공식 `youtube-nocookie.com` iframe 직접 임베드 우선 |
| react-player | `cookpete/react-player` | MIT | 멀티 미디어 임베드 | `REFERENCE` | 필요 시 확장 |
| Jitsi Meet | `jitsi/jitsi-meet` | Apache-2.0 | 자체 호스팅 화상회의 대안 | `DEFERRED` | 초기에는 네이버 웨일온 링크 연동 우선, 자체 서버 미설치 |
| Jitsi React SDK | `jitsi/jitsi-meet-react-sdk` | Apache-2.0 | 인앱 화상회의 임베드 대안 | `DEFERRED` | `MeetingProviderAdapter` 향후 후보 |
| web-push | `web-push-libs/web-push` | MIT | PWA Web Push 발송 | `CANDIDATE` | VAPID 키 설정 후 활성화 |
| Celery | `celery/celery` | BSD-3-Clause | 비동기 작업 큐 | `DEFERRED` | 대량 푸시/예약 발행 규모 확대 시 도입 |
| django-celery-beat | `celery/django-celery-beat` | BSD-3-Clause | 주기적 스케줄링 | `DEFERRED` | SNS 정기 동기화·예약 발행 확대 시 도입 |

---

## 4. BetterOffice + GenOffice Hybrid 확장 참조 저장소 (추가 — 기존 저장소 전부 보존)

| 프로젝트 | 저장소 | 라이선스 | 분석 기준 버전 | 용도 | 상태 | 비고 |
|---|---|---|---|---|---|---|
| BetterOffice | `openooxml/betteroffice` | **Apache-2.0** | `0.6.1` (`@betteroffice/docx-react`, `xlsx-react`, `pptx-react`) | Rust/WASM 기반 브라우저 네이티브 DOCX·XLSX·PPTX 편집·무손실 라운드트립 핵심 엔진 | `CORE` / `ADOPTED` | 고정 버전(`0.6.1`) 지연 로딩 적용 |
| Konva | `konvajs/konva` | MIT | — | 캔버스 기반 슬라이드/도형 보완 편집 | `CANDIDATE` | BetterOffice PPTX 외 추가 디자인 도구 필요 시 |
| react-konva | `konvajs/react-konva` | MIT | — | React 캔버스 바인딩 | `CANDIDATE` | Konva와 함께 검토 |
| PDF.js | `mozilla/pdf.js` | Apache-2.0 | — | 독립 웹 PDF 렌더링 보완 | `CANDIDATE` | `pdf-lib`와 병행 검토 |
