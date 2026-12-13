import type { HwpVerifyResult, RhwpDocumentStateV1, RhwpEditor, RhwpFieldChangedEventV1 } from "@rhwp/editor";
import type { OfficeAdapter, OfficeCapabilities } from "./types";

export interface RhwpMountOptions {
  studioUrl?: string;
  renderer?: "auto" | "canvas2d" | "canvaskit";
  height?: string;
}

/**
 * @rhwp/editor (MIT, Rust+WASM iframe studio) 기반 OfficeAdapter 구현.
 * 반드시 동적 import("@rhwp/editor")를 통해 한글 문서를 열 때만 로드된다.
 */
export class RhwpOfficeAdapter implements OfficeAdapter {
  readonly id = "rhwp";
  readonly supportedExtensions = [".hwp", ".hwpx"];

  private editor: RhwpEditor | null = null;
  private format: "hwp" | "hwpx" = "hwpx";
  private currentFileName = "document.hwpx";
  private hwpctrlReady = false;

  getCapabilities(): OfficeCapabilities {
    return {
      canEdit: true,
      canExportPdf: true, // getPageSvg(page, { profile: 'print' }) 기반 인쇄/PDF 내보내기
      supportsFieldExtraction: true,
      supportsFieldBinding: true,
      supportsBidirectionalSync: true,
    };
  }

  async mount(container: HTMLElement, options: RhwpMountOptions = {}): Promise<void> {
    if (this.editor) {
      this.dispose();
    }
    const { createStudio } = await import("@rhwp/editor");
    const envStudioUrl = (import.meta.env.VITE_RHWP_STUDIO_URL as string | undefined)?.trim();

    this.editor = await createStudio(container, {
      studioUrl: options.studioUrl || envStudioUrl || undefined,
      renderer: options.renderer || "auto",
      width: "100%",
      height: options.height || "100%",
      plugins: ["hwpctrl"],
    });
    this.hwpctrlReady = true;
  }

  private requireEditor(): RhwpEditor {
    if (!this.editor) {
      throw new Error("한글 에디터가 아직 초기화되지 않았습니다.");
    }
    return this.editor;
  }

  async open(file: Blob | ArrayBuffer, filename: string): Promise<void> {
    const editor = this.requireEditor();
    this.currentFileName = filename || "document.hwpx";
    this.format = this.currentFileName.toLowerCase().endsWith(".hwp") ? "hwp" : "hwpx";

    const buffer = file instanceof Blob ? await file.arrayBuffer() : file;
    if (buffer.byteLength === 0) {
      // 빈 신규 문서: Studio 기본 빈 문서 상태로 편집 시작
      return;
    }

    await editor.loadFile(buffer, this.currentFileName, {
      suppressDialogs: true,
      skipUnsavedGuard: true,
    });
  }

  async create(templateBlob?: Blob): Promise<void> {
    if (templateBlob && templateBlob.size > 0) {
      await this.open(templateBlob, "template.hwpx");
    }
  }

  async saveBytes(targetFormat?: "hwp" | "hwpx"): Promise<Uint8Array> {
    const editor = this.requireEditor();
    const fmt = targetFormat || this.format;
    if (fmt === "hwp") {
      return editor.exportHwp();
    }
    return editor.exportHwpx();
  }

  async save(): Promise<Blob> {
    const bytes = await this.saveBytes();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const mime =
      this.format === "hwp" ? "application/x-hwp" : "application/vnd.hancom.hwpx";
    return new Blob([copy], { type: mime });
  }

  async notifyHostSaved(fileName?: string): Promise<void> {
    const editor = this.requireEditor();
    try {
      await editor.notifySaved(fileName || this.currentFileName);
    } catch {
      // 구버전 Studio(notify-saved-v1 미지원) 호환 폴백
    }
  }

  async verifyRoundTrip(): Promise<HwpVerifyResult> {
    const editor = this.requireEditor();
    return editor.exportHwpVerify();
  }

  async getDocumentState(): Promise<RhwpDocumentStateV1 | null> {
    const editor = this.requireEditor();
    try {
      return await editor.getDocumentState();
    } catch {
      return null;
    }
  }

  async pageCount(): Promise<number> {
    return this.requireEditor().pageCount();
  }

  async renderPrintSvgs(): Promise<string[]> {
    const editor = this.requireEditor();
    const total = await editor.pageCount();
    const svgs: string[] = [];
    for (let i = 0; i < total; i += 1) {
      const svg = await editor.getPageSvg(i, { profile: "print" });
      svgs.push(svg);
    }
    return svgs;
  }

  async export(format: "pdf" | "svg" | "txt"): Promise<Blob> {
    if (format === "svg") {
      const svgs = await this.renderPrintSvgs();
      return new Blob([svgs.join("\n")], { type: "image/svg+xml;charset=utf-8" });
    }
    if (format === "txt") {
      const text = await this.extractText();
      return new Blob([text], { type: "text/plain;charset=utf-8" });
    }
    // 브라우저 인쇄용 HTML(SVG 페이지 포함)을 반환 (PDF 저장은 window.print() 연동)
    const svgs = await this.renderPrintSvgs();
    const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${this.currentFileName}</title><style>@page{margin:0}body{margin:0;background:#fff}.page{page-break-after:always;display:flex;justify-content:center}svg{max-width:100%;height:auto}</style></head><body>${svgs
      .map((s) => `<div class="page">${s}</div>`)
      .join("")}</body></html>`;
    return new Blob([html], { type: "text/html;charset=utf-8" });
  }

  async getFields(): Promise<string[]> {
    const editor = this.requireEditor();
    if (!this.hwpctrlReady) return [];
    try {
      const raw = await editor.hwpctrl.call("GetFieldList", [0, 0]);
      if (typeof raw === "string") {
        return raw
          .split("\u0002")
          .map((s) => s.trim())
          .filter(Boolean);
      }
      if (Array.isArray(raw)) {
        return raw.map((x) => String(x)).filter(Boolean);
      }
      return [];
    } catch {
      return [];
    }
  }

  async getFieldValue(fieldName: string): Promise<string | null> {
    const editor = this.requireEditor();
    if (!this.hwpctrlReady) return null;
    try {
      const res = await editor.hwpctrl.call("GetFieldText", [fieldName]);
      return res == null ? null : String(res);
    } catch {
      return null;
    }
  }

  async setFieldValue(fieldName: string, value: string): Promise<void> {
    const editor = this.requireEditor();
    if (!this.hwpctrlReady) return;
    await editor.hwpctrl.call("PutFieldText", [fieldName, value]);
  }

  async setFieldValuesBatch(values: Record<string, string>): Promise<void> {
    const editor = this.requireEditor();
    if (!this.hwpctrlReady) return;
    const entries = Object.entries(values);
    if (entries.length === 0) return;
    await editor.hwpctrl.batch(
      entries.map(([key, val]) => ({ m: "PutFieldText", a: [key, val] }))
    );
  }

  onFieldChanged(listener: (event: RhwpFieldChangedEventV1) => void): () => void {
    const editor = this.requireEditor();
    try {
      return editor.onFieldChanged(listener);
    } catch {
      return () => {};
    }
  }

  async extractText(): Promise<string> {
    const editor = this.requireEditor();
    if (!this.hwpctrlReady) return "";
    try {
      const text = await editor.hwpctrl.call("GetTextFile", ["TEXT", ""]);
      return typeof text === "string" ? text : "";
    } catch {
      return "";
    }
  }

  dispose(): void {
    if (this.editor) {
      this.editor.destroy();
      this.editor = null;
    }
    this.hwpctrlReady = false;
  }
}
