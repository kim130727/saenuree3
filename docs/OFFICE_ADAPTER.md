# Office Adapter 설계 (`OFFICE_ADAPTER.md`)

## 1. 공통 어댑터 인터페이스 (`frontend/src/adapters/office/types.ts`)

모든 문서 편집기(HWP/HWPX, DOCX, XLSX, PPTX, PDF, Markdown)는 공통 인터페이스로 추상화하고, **문서를 열 때만 lazy loading**한다.

```ts
export interface OfficeCapabilities {
  canEdit: boolean;
  canExportPdf: boolean;
  supportsFieldExtraction: boolean;
  supportsFieldBinding: boolean;
  supportsBidirectionalSync: boolean;
}

export interface OfficeAdapter {
  readonly id: string;
  readonly supportedExtensions: string[];
  getCapabilities(): OfficeCapabilities;
  open(file: Blob | ArrayBuffer, filename: string): Promise<void>;
  create(templateBlob?: Blob): Promise<void>;
  save(): Promise<Blob>;
  export(format: 'pdf' | 'svg' | 'txt'): Promise<Blob>;
  getFields(): Promise<string[]>;
  getFieldValue(fieldName: string): Promise<string | null>;
  setFieldValue(fieldName: string, value: string): Promise<void>;
  extractText(): Promise<string>;
  dispose(): void;
}
```

## 2. 형식별 엔진 전략
- **HWP / HWPX (Phase 2)**: `@rhwp/editor` + `@rhwp/core` (MIT, WASM, `GetFieldList`/`GetFieldText`/`PutFieldText`)
- **Markdown / TXT (Phase 1-2)**: 경량 내장 웹 에디터
- **DOCX / PPTX (Phase 5)**: GenOffice 순수 TS OOXML 엔진(Apache-2.0) + `docxtemplater` / `PptxGenJS`
- **XLSX (Phase 5)**: Univer 오픈소스 코어(Apache-2.0) + `exceljs` 입출력 보완
- **PDF (Phase 5)**: PDF 뷰어 + `pdf-lib`
- **대안**: 서버사이드 고급 편집 필요 시 ONLYOFFICE DocumentServer 어댑터 연결 가능 (AGPL 검토 필수)
