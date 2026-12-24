# 개발 로드맵 (`ROADMAP.md`)

## 진행 현황 요약

| Phase | 목표 | 상태 | 핵심 산출물 |
|---|---|---|---|
| **Phase 0** | 기존 프로젝트 및 오픈소스 분석 | **완료** | `eapproval` 분석·회귀 테스트(8/8), 오픈소스 라이선스/웹전환성 분석, 아키텍처·DB·ADR 문서화 |
| **Phase 1** | 통합 업무 플랫폼 기초 구축 | **완료** | Django `workspace` 앱, 부서/권한, `StorageAdapter`(로컬+Google Drive 메타), React Workspace UI, 전자결재 통합 대시보드 |
| **Phase 2** | 한글 웹 오피스 | **완료** | `@rhwp/editor` lazy loading(`RhwpOfficeAdapter`), 바이너리 업로드/저장 API, 자동 저장, `exportHwpVerify` 검증, PDF/인쇄 출력, 누름틀 감지 |
| **Phase 3** | 템플릿 및 데이터베이스 | **완료** | `DocumentTemplate`/`TemplateVersion`/`DocumentSubmission`, JSON Schema 검증·동적 입력폼, Template Builder, 누름틀 배치 바인딩, 행사 결과 보고서 & 설교 원고 검증 |
| **Phase 4** | 전자결재 연동 | **완료** | 오피스/템플릿→`eapproval` 상신, 기본 결재선, 상신 시점 해시/스냅샷 불변 고정, 상태 동기화, 승인/반려 UI, 시나리오 B·E 검증 |
| **Phase 5** | 통합 오피스 확장 | **완료** | 지연 로딩 DOCX(`docx`/`mammoth`)·PPTX(`jszip`/`pptxgenjs`)·XLSX(`exceljs`)·PDF(`pdf-lib`) 브라우저 편집/열람 + 선택적 ONLYOFFICE 어댑터(HMAC/SSRF 검증) |
| **Phase 6** | Worship Studio | **완료** | `Sermon`/`WorshipService` 모델·API, 설교 아카이브, 예배 순서·찬양 관리, `PptxGenJS` 예배 PPTX 자동 생성 (실시간 송출 제외) |
| **Phase 7** | Hanabok Data | **완료** | 승인 데이터(`APPROVED`) 기준 부서별·월별 사역 통계, CSV/XLSX/PPTX 연간 사역보고서 자동 생성, 시나리오 D 검증 |
| **Phase 8** | Hanabok AI 및 MCP | **완료** | 선택적 AI 활성화(`CHURCH_AI_ENABLED=false` 기본), PII 자동 마스킹(`pii_masker.py`), 권한 검증·고권한 차단 교회 전용 MCP 도구 API |
| **Phase 9** | 모바일 및 운영 안정화 | **완료** | PWA(`manifest.webmanifest`, API 비캐시 `sw.js`), 모바일 하단 탭 UX, 백업 스크립트(`scripts/backup_eapproval.ps1`), 운영 매뉴얼(`docs/OPERATIONS_MANUAL.md`) |
| **v1.1 확장** | 전자주보·홈페이지·웨일온·공동체·알림 | **완료** | `Bulletin`(DOMPurify/QR), `PublicChurchHome`+경량 CMS+YouTube/Instagram, `WhaleOnProviderAdapter` 화상회의, 통합 `Notification` |

## 명시적 개발 보류 범위 (향후 확장 후보)

아래 기능은 현재 개발 범위에서 **명시적으로 제외**하며, 향후 별도 프로젝트 또는 Phase 10+ 후보로만 기록한다:
- 실시간 예배 화면 송출
- 방송실 원격 화면 제어 및 프로젝터 제어
- OBS 연동 및 라이브 스트리밍
- 실시간 찬양/설교 자막 송출
- 원격 슬라이드 넘김
- 실시간 동시 공동 편집(CRDT/Yjs) — 초기에는 수정 잠금 및 충돌 감지 기반 안정성 우선
