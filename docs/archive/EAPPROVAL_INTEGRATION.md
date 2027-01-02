# 기존 `eapproval` 전자결재 통합 설계 (`EAPPROVAL_INTEGRATION.md`)

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

> **이전 설계 기록** · 기존 서버 연결과 업무 기능을 중단했다. 이 문서의 서버 실행·배포 절차는 현재 적용하지 않는다. [현재 실행 방법](../../README.md)

## 1. 기존 시스템 분석 결과 (`eapproval/`)
- **모델**: `accounts.Profile`, `approvals.Document`, `approvals.DocumentLine`, `approvals.Attachment`
- **상태 전이**: `DRAFT` → `SUBMITTED`/`IN_PROGRESS` → `COMPLETED` 또는 `REJECTED`
- **결재선 정책** (`approvals/services.py`):
  - `CONSULT`(협의): 미처리 협의자가 남아있는 동안 동시 처리 가능
  - `APPROVE`(결재): 협의가 모두 끝난 뒤 `order` 순차 처리
  - `RECEIVE`(수신): 완료 후 열람 처리
- **권한 규칙** (`approvals/permissions.py`): `User.groups`의 `CHAIR` 그룹, 작성자, 결재선 포함자, 첨부 업로더 기준

## 2. 통합 원칙
1. 기존 URL(`/approvals/...`, `/accounts/...`)과 템플릿 화면을 그대로 유지한다.
2. 신규 Workspace UI에서 기존 결재 현황(대기함, 내 기안, 완료, 반려, 수신)을 `/api/v1/approvals/summary/` API로 통합 조회하고, 기존 결재 상세/처리 화면과 자연스럽게 연동한다.
3. Phase 4에서 오피스 문서(`OfficeDocument`)를 결재 상신할 때:
   - `approvals.services.create_document_with_lines_and_files()`를 재사용
   - 상신 시점의 파일 SHA-256 해시, 버전, 구조화 입력값 스냅샷을 `DocumentRevision(is_approval_snapshot=True)`에 고정
   - 결재 진행 중 원본 문서가 수정되어도 승인 대상 스냅샷은 불변 유지
   - 승인 완료 후 수정이 필요하면 기존 승인본을 덮어쓰지 않고 신규 버전/재기안으로 처리
