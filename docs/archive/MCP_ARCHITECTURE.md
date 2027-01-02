# Hanabok AI 및 MCP 아키텍처 (`MCP_ARCHITECTURE.md`)

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

## 1. 선택적 활성화 원칙
- AI 기능 없이도 문서 작성, 저장, 템플릿, 전자결재 등 모든 핵심 업무가 100% 동작해야 한다.
- 개인의 ChatGPT/Claude 구독 로그인 정보를 공용 서버에서 수집하거나 공유하는 구조는 금지한다. 공식 API 및 허용된 인증 방식만 사용한다.

## 2. 개인정보 및 민감정보 보호
- 목회 상담 자료, 기도 제목, 재정 상세 정보, 성도 개인정보(연락처 등)는 기본적으로 외부 AI 전송 대상에서 제외하며, 필요 시 PII 마스킹을 선행한다.

## 3. 교회 전용 MCP 도구 계획 (Phase 8)
- 읽기/조회: `template_list`, `template_get_schema`, `document_read`, `sermon_search`, `ministry_data_query`, `approval_status_get`
- 작성/생성: `document_create_from_template`, `document_update_fields`, `document_generate`, `document_save`, `worship_material_create`, `ministry_report_generate`
- **권한 통제**: 결재 승인, 문서 공유, 공식 제출 등 고권한 작업은 AI가 단독 실행할 수 없으며 반드시 사용자의 명시적 확인과 서버 측 권한 검사를 거친다.
