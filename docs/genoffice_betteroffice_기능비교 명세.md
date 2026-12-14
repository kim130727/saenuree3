# GenOffice vs BetterOffice 기능 비교 명세

새누리3교회 Church Office 적용을 위한 비교 자료입니다. 기존 CSV의 22개 항목을 그대로 정리했습니다.

## 참고 저장소

- [GenOffice](https://github.com/genspark-ai/genoffice)
- [BetterOffice](https://github.com/openooxml/betteroffice)

> 검증 범위: 앞선 비교표 기준이며 실제 기능별 실행 검증은 완료되지 않았습니다.

## 아키텍처

| 기능명 | GenOffice | BetterOffice | Church Office 적용 방향 | 검증 상태 |
| --- | --- | --- | --- | --- |
| 제품 성격 | 완성형 오피스 | 오피스 엔진·SDK·편집기 | BetterOffice 기반, GenOffice 기능 참고 | 앞선 비교표 기준·실행 검증 미완료 |
| 핵심 기술 | TypeScript + Rust 일부 | Rust + WASM | Rust + WASM 엔진, React UI | 앞선 비교표 기준·실행 검증 미완료 |
| 실행 환경 | Electron 데스크톱 중심 | 웹·네이티브·서버 | 웹 중심 | 앞선 비교표 기준·실행 검증 미완료 |
| React 임베딩 | 이식 작업 필요 | 공식 지원 | BetterOffice | 앞선 비교표 기준·실행 검증 미완료 |
| 오피스 UI | 풍부한 기능 중심 | 임베딩 및 편집 중심 | GenOffice 참고 | 앞선 비교표 기준·실행 검증 미완료 |
| AI 편집 | 내장 에이전트 | Agent SDK | 기존 엔진 활용 | 앞선 비교표 기준·실행 검증 미완료 |
| MCP | 지원 | 지원 | 공통 편집 명령 연동 | 앞선 비교표 기준·실행 검증 미완료 |
| 실시간 공동 편집 | 공식 지원 범위 미확인 | 공식 지원 | BetterOffice 기반 검증 | 앞선 비교표 기준·실행 검증 미완료 |
| 오프라인 처리 | 지원 | 구현 가능 | 오프라인 기능 검토 | 앞선 비교표 기준·실행 검증 미완료 |
| 라이선스 | Apache 2.0 | Apache 2.0 | 라이선스 및 의존성 조건 확인 | 앞선 비교표 기준·실행 검증 미완료 |
| 교회 웹앱 적용 | 기능별 선별 이식 | 기본 엔진으로 활용 | BetterOffice 기반 | 앞선 비교표 기준·실행 검증 미완료 |

## 파일 형식

| 기능명 | GenOffice | BetterOffice | Church Office 적용 방향 | 검증 상태 |
| --- | --- | --- | --- | --- |
| 워드 DOCX | 지원 | 지원 | BetterOffice | 앞선 비교표 기준·실행 검증 미완료 |
| 엑셀 XLSX | 지원 | 지원 | BetterOffice | 앞선 비교표 기준·실행 검증 미완료 |
| 파워포인트 PPTX | 지원 | 지원 | BetterOffice | 앞선 비교표 기준·실행 검증 미완료 |
| 한글 HWP | 별도 지원 미확인 | 별도 지원 미확인 | rhwp | 앞선 비교표 기준·실행 검증 미완료 |
| 한글 HWPX | 별도 지원 미확인 | 별도 지원 미확인 | rhwp | 앞선 비교표 기준·실행 검증 미완료 |
| PDF 편집 | 지원 | 전용 편집기 미확인 | GenOffice 참고 | 앞선 비교표 기준·실행 검증 미완료 |
| Markdown | 지원 | 전용 편집기 미확인 | GenOffice 참고 | 앞선 비교표 기준·실행 검증 미완료 |
| HTML 편집 | 지원 | 전용 편집기 미확인 | GenOffice 참고 | 앞선 비교표 기준·실행 검증 미완료 |
| 다이어그램 | 지원 | Visio 관련 지원 | 비교 후 선택 | 앞선 비교표 기준·실행 검증 미완료 |
| 구형 DOC·XLS·PPT 변환 | 지원 | 미확인 | 추후 추가 | 앞선 비교표 기준·실행 검증 미완료 |
| ODF 파일 변환 | 지원 | 미확인 | 추후 추가 | 앞선 비교표 기준·실행 검증 미완료 |

