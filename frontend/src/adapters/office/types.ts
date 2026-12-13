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
  export(format: "pdf" | "svg" | "txt"): Promise<Blob>;
  getFields(): Promise<string[]>;
  getFieldValue(fieldName: string): Promise<string | null>;
  setFieldValue(fieldName: string, value: string): Promise<void>;
  extractText(): Promise<string>;
  dispose(): void;
}
