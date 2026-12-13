import { useCallback, useEffect, useRef, useState } from "react";
import { DocxEditor, type DocxEditorRef } from "@betteroffice/docx-react";
import "@betteroffice/docx-react/styles.css";
import { Download, ExternalLink, Loader2, Redo2, Save, Undo2, X } from "lucide-react";
import { workspaceApi } from "../api/client";
import {
  createBetterOfficeCommandAdapter,
  type ChurchOfficeCommandAdapter,
} from "../adapters/office/commandAdapter";
import type { OfficeDocumentItem } from "../types/workspace";

interface DocxEditorPanelProps {
  document: OfficeDocumentItem;
  canEdit: boolean;
  onUpdated: (updated: OfficeDocumentItem) => void;
  onSwitchOnlyOffice?: () => void;
  onClose: () => void;
}

/**
 * BetterOffice Rust/WASM DOCX 공식 React 에디터 (@betteroffice/docx-react@0.6.1, Apache-2.0).
 * 빈 신규 문서는 docx(MIT)로 유효한 초기 OOXML을 자동 생성해 즉시 편집할 수 있다.
 */
export default function DocxEditorPanel({
  document: doc,
  canEdit,
  onUpdated,
  onSwitchOnlyOffice,
  onClose,
}: DocxEditorPanelProps) {
  const editorApiRef = useRef<DocxEditorRef | null>(null);
  const cmdAdapterRef = useRef<ChurchOfficeCommandAdapter | null>(null);
  const latestDocRef = useRef(doc);
  latestDocRef.current = doc;

  const [docBytes, setDocBytes] = useState<Uint8Array | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("BetterOffice DOCX WASM 엔진을 준비하는 중...");
  const [onlyOfficeReady, setOnlyOfficeReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const loadDocx = async () => {
      setLoading(true);
      setMessage("DOCX 문서를 불러오는 중...");
      try {
        void workspaceApi
          .getOnlyOfficeConfig(doc.id)
          .then((cfg) => {
            if (!cancelled) setOnlyOfficeReady(Boolean(cfg.configured));
          })
          .catch(() => {});

        const { buffer } = await workspaceApi.getDocumentBytes(doc.id);
        let bytes: Uint8Array;
        if (buffer.byteLength === 0) {
          const { Document, Packer, Paragraph, TextRun } = await import("docx");
          const blank = new Document({
            sections: [
              {
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: doc.title, bold: true, size: 28 })],
                  }),
                  new Paragraph({
                    children: [new TextRun({ text: "" })],
                  }),
                ],
              },
            ],
          });
          const blob = await Packer.toBlob(blank);
          bytes = new Uint8Array(await blob.arrayBuffer());
        } else {
          bytes = new Uint8Array(buffer);
        }

        if (!cancelled) {
          setDocBytes(bytes);
          setMessage(`BetterOffice DOCX 준비 완료 (v${doc.version})`);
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

  const persistBuffer = useCallback(
    async (buf: ArrayBuffer | Uint8Array) => {
      const current = latestDocRef.current;
      setSaving(true);
      setMessage("DOCX 저장 중...");
      try {
        const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
        const res = await workspaceApi.saveDocumentBytes(current.id, bytes, {
          expectedEtag: current.remote_etag,
          note: "BetterOffice DOCX 저장",
        });
        latestDocRef.current = res.document;
        onUpdated(res.document);
        setMessage(`저장 완료 (v${res.document.version})`);
      } catch (err) {
        setMessage(err instanceof Error ? err.message : "DOCX 저장에 실패했습니다.");
      } finally {
        setSaving(false);
      }
    },
    [onUpdated]
  );

  const handleHostSave = async () => {
    const api = editorApiRef.current;
    if (!api) return;
    setSaving(true);
    try {
      const exported = await api.save();
      if (exported) {
        await persistBuffer(exported);
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "DOCX 내보내기 실패");
      setSaving(false);
    }
  };

  return (
    <section className="bg-white rounded-2xl border-2 border-blue-200 overflow-hidden shadow-sm">
      <div className="px-4 py-3 bg-blue-50/70 border-b border-blue-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-blue-600 text-white text-xs font-bold">
              BetterOffice DOCX
            </span>
            <h2 className="font-bold text-slate-900">{doc.title}</h2>
            <span className="text-xs text-slate-500">v{doc.version}</span>
          </div>
          <p className="text-xs text-blue-800 mt-0.5">{message}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <>
              <button
                onClick={() => void cmdAdapterRef.current?.undo()}
                className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                title="실행 취소 (Undo)"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => void cmdAdapterRef.current?.redo()}
                className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                title="다시 실행 (Redo)"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => void handleHostSave()}
                disabled={saving || loading}
                className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? "저장 중..." : "저장"}
              </button>
            </>
          )}

          {onlyOfficeReady && onSwitchOnlyOffice && (
            <button
              onClick={onSwitchOnlyOffice}
              className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              ONLYOFFICE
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

      {loading || !docBytes ? (
        <div className="p-12 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          BetterOffice DOCX WASM 엔진을 불러오는 중...
        </div>
      ) : (
        <div className="w-full h-[72vh] min-h-[560px]">
          <DocxEditor
            documentBuffer={docBytes}
            fileName={`${doc.title}.docx`}
            readOnly={!canEdit}
            mode={canEdit ? "editing" : "viewing"}
            downloadOnSave={false}
            onReady={(api) => {
              editorApiRef.current = api;
              cmdAdapterRef.current = createBetterOfficeCommandAdapter(
                "betteroffice-docx",
                (api as unknown as { commands?: Record<string, unknown> }).commands || null
              );
            }}
            onSave={(buf) => {
              void persistBuffer(buf);
            }}
            onError={(err) => {
              setMessage(`편집기 오류: ${err.message}`);
            }}
          />
        </div>
      )}
    </section>
  );
}
