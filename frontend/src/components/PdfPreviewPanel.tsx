import { useEffect, useState } from "react";
import { Download, Loader2, X } from "lucide-react";
import { workspaceApi } from "../api/client";
import type { OfficeDocumentItem } from "../types/workspace";

interface PdfPreviewPanelProps {
  document: OfficeDocumentItem;
  onClose: () => void;
}

/**
 * Phase 5: PDF 열람 및 pdf-lib 기반 메타데이터/페이지 수 검사 패널 (지연 로딩).
 */
export default function PdfPreviewPanel({ document: doc, onClose }: PdfPreviewPanelProps) {
  const [blobUrl, setBlobUrl] = useState<string>("");
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let url = "";
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const { buffer } = await workspaceApi.getDocumentBytes(doc.id);
        if (buffer.byteLength === 0) {
          if (!cancelled) setError("빈 PDF 파일입니다.");
          return;
        }
        const { PDFDocument } = await import("pdf-lib");
        try {
          const pdf = await PDFDocument.load(buffer, { ignoreEncryption: true });
          if (!cancelled) setPageCount(pdf.getPageCount());
        } catch {
          // 일부 특수 PDF는 브라우저 내장 뷰어로만 열람
        }
        url = URL.createObjectURL(new Blob([buffer], { type: "application/pdf" }));
        if (!cancelled) setBlobUrl(url);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "PDF 로드 실패");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [doc.id]);

  return (
    <section className="bg-white rounded-2xl border-2 border-rose-200 overflow-hidden shadow-sm">
      <div className="px-4 py-3 bg-rose-50/60 border-b border-rose-200 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-xs font-bold">PDF</span>
          <h2 className="font-bold text-slate-900">{doc.title}</h2>
          {pageCount != null && <span className="text-xs text-slate-600">{pageCount}쪽</span>}
        </div>
        <div className="flex items-center gap-2">
          <a
            href={`/api/v1/documents/${doc.id}/download/`}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium inline-flex items-center gap-1"
          >
            <Download className="w-3.5 h-3.5" />
            다운로드
          </a>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="p-10 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          PDF 불러오는 중...
        </div>
      ) : error ? (
        <div className="p-8 text-center text-sm text-rose-700">{error}</div>
      ) : (
        <iframe title={doc.title} src={blobUrl} className="w-full h-[70vh] min-h-[500px] border-0" />
      )}
    </section>
  );
}
