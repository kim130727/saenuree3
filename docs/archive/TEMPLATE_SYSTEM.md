# 템플릿 기반 문서 작성 시스템 (`TEMPLATE_SYSTEM.md`)

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

## 1. Template First & Data First 구조
- 관리자가 교회의 공식 HWP/HWPX/DOCX/XLSX/PPTX 양식을 등록하면 `DocumentTemplate`과 `TemplateVersion`이 생성된다.
- 입력 항목은 JSON Schema(`schema_json`)와 문서 바인딩 규칙(`bindings_json`)으로 정의하므로 신규 양식 추가 시 Django 모델/DB 마이그레이션이 필요 없다.

## 2. 문서 형식별 필드 바인딩
- **HWP/HWPX**: 누름틀·지정 필드 — `rhwp`의 `GetFieldList`, `GetFieldText`, `PutFieldText` API 사용
- **DOCX**: Content Control / Bookmark / `docxtemplater` 플레이스홀더
- **XLSX**: Named Range / 셀 주소 / 반복 영역 (`exceljs`)
- **PPTX**: 이름 지정 Shape / 플레이스홀더 / 반복 슬라이드 (`PptxGenJS`)
- 복잡한 XML을 단순 문자열 치환하여 원본 서식을 훼손하지 않는다.

## 3. 작성 모드 및 충돌 처리
- **Form Mode**: 동적 입력폼(JSON Schema) → 템플릿 필드 바인딩 → 원본 문서 생성
- **Office Mode**: 오피스 에디터 직접 편집 → 지원 엔진에 한해 바인딩 필드값 추출
- **Hybrid Mode**: 좌측 입력폼 + 우측 문서 미리보기/편집기
- 자유 편집 영역을 덮어쓰지 않으며, DB 값과 문서 값이 불일치할 때 충돌 감지 및 사용자 확인 절차를 제공한다.
