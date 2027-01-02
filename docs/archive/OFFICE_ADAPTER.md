# Office Adapter 설계 (`OFFICE_ADAPTER.md`)

> 이관 당시의 참고 자료입니다. 현재 적용 범위는 [기술 문서 목록](../README.md)에서 확인하세요.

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

## 2. 형식별 엔진 전략 (BetterOffice + GenOffice Hybrid, ADR-006)
- **HWP / HWPX**: `@rhwp/editor@0.9.2` + `@rhwp/core@0.9.2` (MIT, Rust+WASM, `GetFieldList`/`GetFieldText`/`PutFieldText`)
- **DOCX**: `@betteroffice/docx-react@0.6.1` (Apache-2.0, Rust+WASM, Web Worker, `DocxEditor` + `commands` store + `listContentControls` + `proposeChanges`)
- **XLSX**: `@betteroffice/xlsx-react@0.6.1` (Apache-2.0, Rust+WASM, Web Worker, `XlsxEditor` + `commands` store + `exportStructured`)
- **PPTX**: `@betteroffice/pptx-react@0.6.1` + `@betteroffice/fonts@0.5.0` (Apache-2.0, Rust+WASM, Web Worker, `PptxEditor` + `commands` store)
- **PDF**: `pdf-lib` (MIT) + 브라우저 뷰어 (향후 `mozilla/pdf.js` 보완)
- **Markdown / TXT**: 경량 내장 웹 에디터
- **공통 명령 계층**: `frontend/src/adapters/office/commandAdapter.ts` (`execute`, `canExecute`, `getCommandState`, `getSelection`, `getCapabilities`, `subscribe`, `undo`, `redo`)
- **대안**: 서버사이드 고급 편집 필요 시 ONLYOFFICE DocumentServer 어댑터(`ONLYOFFICE_SERVER_URL`) 선택적 연결 가능
