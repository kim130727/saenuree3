import { useEffect, useState } from "react";
import { Download, ExternalLink, Eye, FileEdit, Loader2, Save, X } from "lucide-react";
import { workspaceApi } from "../api/client";
import type { OfficeDocumentItem } from "../types/workspace";

interface DocxEditorPanelProps {
  document: OfficeDocumentItem;
  canEdit: boolean;
  onUpdated: (updated: OfficeDocumentItem) => void;
  onSwitchOnlyOffice?: () => void;
  onClose: () => void;
}

/**
 * Phase 5: 브라우저 네이티브 DOCX 편집/미리보기 패널 (지연 로딩).
 * - 열기: mammoth (BSD-2-Clause) HTML 미리보기 + JSZip (MIT) OOXML word/document.xml 문단 추출
 * - 저장: docx (MIT) OOXML 생성 및 ETag 충돌 감지 저장
 * - 선택적 확장: ONLYOFFICE_SERVER_URL 설정 시 ONLYOFFICE 고급 편집기 전환 버튼 자동 표시
 */
export default function DocxEditorPanel({
  document: doc,
  canEdit,
  onUpdated,
  onSwitchOnlyOffice,
  onClose,
}: DocxEditorPanelProps) {
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const [paragraphsText, setParagraphsText] = useState("");
  const [previewHtml, setPreviewHtml] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [onlyOfficeReady, setOnlyOfficeReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const loadDocx = async () => {
      setLoading(true);
      setMessage("");
      try {
        void workspaceApi
          .getOnlyOfficeConfig(doc.id)
          .then((cfg) => {
            if (!cancelled) setOnlyOfficeReady(Boolean(cfg.configured));
          })
          .catch(() => {});

        const { buffer } = await workspaceApi.getDocumentBytes(doc.id);
        if (buffer.byteLength === 0) {
          if (!cancelled) {
            setParagraphsText(`${doc.title}\n\n여기에 워드 문서 본문을 입력하세요.`);
            setPreviewHtml(`<p><strong>${doc.title}</strong></p><p>여기에 워드 문서 본문을 입력하세요.</p>`);
            setMessage("새 DOCX 문서가 준비되었습니다.");
            setLoading(false);
          }
          return;
        }

        const mammoth = await import("mammoth");
        const [htmlRes, rawTextRes] = await Promise.all([
          mammoth.convertToHtml({ arrayBuffer: buffer }),
          mammoth.extractRawText({ arrayBuffer: buffer }),
        ]);

        if (!cancelled) {
          setPreviewHtml(htmlRes.value || "<p>(빈 문서)</p>");
          setParagraphsText(rawTextRes.value || "");
          setMessage(`DOCX 로드 완료 (v${doc.version})`);
        }
      } catch (err) {
        if (!cancelled) {
          setMessage(err instanceof Error ? err.message : "DOCX 문서를 불러오지 못했습니다.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void loadDocx();
    return () => {
      cancelled = true;
    };
  }, [doc.id, doc.title, doc.version]);

  const handleSave = async () => {
    setSaving(true);
    setMessage("DOCX OOXML 생성 및 저장 중...");
    try {
      const { Document, Packer, Paragraph, TextRun } = await import("docx");
      const lines = paragraphsText.split(/\r?\n/);
      const docxDoc = new Document({
        sections: [
          {
            properties: {},
            children: lines.map(
              (line, idx) =>
                new Paragraph({
                  children: [
                    new TextRun({
                      text: line,
                      bold: idx === 0,
                      size: idx === 0 ? 28 : 22,
                    }),
                  ],
                })
            ),
          },
        ],
      });

      const blob = await Packer.toBlob(docxDoc);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const res = await workspaceApi.saveDocumentBytes(doc.id, bytes, {
        expectedEtag: doc.remote_etag,
        note: "DOCX 브라우저 편집 저장",
      });
      onUpdated(res.document);

      // 미리보기 HTML 즉시 갱신
      const mammoth = await import("mammoth");
      const htmlRes = await mammoth.convertToHtml({ arrayBuffer: bytes.buffer });
      setPreviewHtml(htmlRes.value);
      setMessage(`저장 완료 (v${res.document.version})`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "DOCX 저장에 실패했습니다.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="bg-white rounded-2xl border-2 border-blue-200 overflow-hidden shadow-sm">
      <div className="px-4 py-3 bg-blue-50/70 border-b border-blue-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-blue-600 text-white text-xs font-bold">DOCX</span>
            <h2 className="font-bold text-slate-900">{doc.title}</h2>
            <span className="text-xs text-slate-500">v{doc.version}</span>
          </div>
          {message && <p className="text-xs text-blue-800 mt-0.5">{message}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-300 bg-white overflow-hidden text-xs">
            <button
              onClick={() => setMode("edit")}
              className={`px-2.5 py-1.5 inline-flex items-center gap-1 cursor-pointer ${
                mode === "edit" ? "bg-blue-600 text-white font-semibold" : "text-slate-600"
              }`}
            >
              <FileEdit className="w-3.5 h-3.5" />
              편집
            </button>
            <button
              onClick={() => setMode("preview")}
              className={`px-2.5 py-1.5 inline-flex items-center gap-1 cursor-pointer ${
                mode === "preview" ? "bg-blue-600 text-white font-semibold" : "text-slate-600"
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              서식 미리보기
            </button>
          </div>

          {onlyOfficeReady && onSwitchOnlyOffice && (
            <button
              onClick={onSwitchOnlyOffice}
              className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              ONLYOFFICE로 열기
            </button>
          )}

          {canEdit && (
            <button
              onClick={() => void handleSave()}
              disabled={saving || loading}
              className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? "저장 중..." : "저장"}
            </button>
          )}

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
          DOCX 문서를 불러오는 중...
        </div>
      ) : mode === "edit" ? (
        <div className="p-5">
          <textarea
            rows={14}
            readOnly={!canEdit}
            value={paragraphsText}
            onChange={(e) => setParagraphsText(e.target.value)}
            className="w-full p-4 rounded-xl border border-slate-300 text-base leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <p className="text-xs text-slate-400 mt-2">
            첫 번째 줄은 제목(굵게)으로, 이후 줄바꿈은 개별 DOCX 문단으로 저장됩니다.
          </p>
        </div>
      ) : (
        <div
          className="p-6 prose max-w-none text-slate-800 bg-slate-50/40 min-h-[360px]"
          dangerouslySetInnerHTML={{ __html: previewHtml }}
        />
      )}
    </section>
  );
}
