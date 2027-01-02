# 하나복오피스 첫 개발 지침

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

대상 `C:\projects\hanabok-office` · [전체 기획](HANABOK_PLAN.md) · [공통 구조](HANABOK_ARCHITECTURE.md) · [편집기 규격](OFFICE_ADAPTER.md)

## 제품의 경계

한 편집기를 웹 패키지와 Windows 앱에서 재사용한다. 정적 웹 데모는 가상 문서, Windows는 사용자가 고른 로컬 파일, 호스트 웹 앱은 권한이 확인된 문서 저장소를 연결한다. 자체 Django·DB·로그인 서버를 만들지 않는다. 문서 등록·공유·원본 다운로드·상신과 스냅샷은 `saenuree3`가 담당한다.

| 참고할 원본 | 첫 이관 작업 |
|---|---|
| `frontend/src/adapters/office/` | 명령·리본·저장소를 분리하고 `workspaceApi`와 전체 호스트 문서 타입의 직접 의존을 줄인다. |
| `frontend/src/components/DocxEditorPanel.tsx`, `OfficeRibbon.tsx`, `useOfficeFile.ts` | DOCX 하나부터 읽기·저장·사본 다운로드·버전 충돌을 검증한다. |
| 같은 폴더의 `SpreadsheetPanel.tsx`, `PptxEditorPanel.tsx`, `HwpEditorPanel.tsx` | 형식별로 지연 로딩한다. HWP의 직접 API 호출과 다운로드 URL을 주입 방식으로 바꾼다. |
| `frontend/tests/office.test.mjs`, `frontend/package-lock.json` | 명령 테스트와 엔진 버전을 확인하고 필요한 의존성만 새 프로젝트에 추가한다. |
| `frontend/office/`, `frontend/vite.office.ts`, `desktop/HanabokOffice.csproj` | 준비 파일만 있다. `main.tsx`, Windows 실행 진입점과 설치 프로그램은 아직 없다. |

## 첫 개발 단위

1. [오픈소스 검토](../OPEN_SOURCE_REFERENCES.md)를 읽는다. [OfficeFilePort](../../contracts/v1/ports.ts)로 문서 한 개의 읽기·저장을 먼저 구현한다. [createOfficeDemo](../../contracts/v1/demo.ts)에 유효한 테스트 DOCX 바이트를 전달한다. 예제 자체는 편집기나 파일 생성기가 아니다.
2. 호스트에서는 문서 ID를 묶어 `getDocumentBytes`와 `saveDocumentBytes`를 연결한다. 새 버전·ETag를 반영하고 이전 ETag로 저장하면 편집본을 보존한다. 새로 만들기·권한·선택적 ONLYOFFICE 설정·상신은 별도 기능으로 주입한다.
3. Windows에서는 WebView2 초안과 Tauri 2 후보로 동일 문서 열기·다른 이름으로 저장·오프라인 재실행을 비교하고 결정 근거를 남긴다. 저장 취소·외부 파일 변경·덮어쓰기 충돌·읽기 전용을 시험한다. 파일 경로 권한은 사용자가 선택한 범위로 제한한다.
4. DOCX 이후 XLSX·PPTX·HWP/HWPX를 확장한다. WASM, 워커, 글꼴, rhwp Studio의 로컬 공급 가능 여부와 라이선스 고지를 확인한다. 오프라인 확인 전에는 형식별 지원을 약속하지 않는다.

**인수 기준**  사용자 파일을 외부로 보내지 않고 가상 DOCX를 편집하고 사본을 다시 연다. 원본과 사본의 표·그림·쪽 배치를 비교한다. 웹 충돌 검증과 Windows 설치·실행·제거 결과를 구분해 기록한다. 데스크톱 설치 파일은 웹 npm 패키지와 별도로 제공한다.

## 첫 개발 요청문

> 현재 폴더를 하나복오피스 공통 편집기와 웹·Windows 앱 프로젝트로 구성해 주세요. C:\projects\saenuree3\docs\HANABOK_PLAN.md와 HANABOK_ARCHITECTURE.md, HANABOK_OFFICE_HANDOVER.md, OPEN_SOURCE_REFERENCES.md를 먼저 읽으세요. contracts/v1의 OfficeFilePort를 이용해 웹에서 DOCX를 열고 사본을 저장하는 데모를 만든 뒤 Windows에서 같은 편집기를 로컬 파일에 연결하는 시험을 진행해 주세요. 독립 Django·DB 없이 제품과 데모 빌드를 분리하고 지원 여부를 검증한 항목만 기록하세요. 원본 저장소는 읽기 전용으로 사용하고 외부 배포는 하지 마세요.
