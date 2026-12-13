import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PptxEditor, type PptxAsyncEditorApi } from "@betteroffice/pptx-react";
import { resolveMetricCompatFace } from "@betteroffice/fonts";
import { Download, ExternalLink, Loader2, Redo2, Save, Undo2, X } from "lucide-react";
import { workspaceApi } from "../api/client";
import {
  createBetterOfficeCommandAdapter,
  type ChurchOfficeCommandAdapter,
} from "../adapters/office/commandAdapter";
import type { OfficeDocumentItem } from "../types/workspace";

interface PptxEditorPanelProps {
  document: OfficeDocumentItem;
  canEdit: boolean;
  onUpdated: (updated: OfficeDocumentItem) => void;
  onSwitchOnlyOffice?: () => void;
  onClose: () => void;
}

/**
 * BetterOffice Rust/WASM PPTX 공식 React 에디터 (@betteroffice/pptx-react@0.6.1, Apache-2.0).
 * 빈 신규 프레젠테이션은 PptxGenJS(MIT)로 유효한 초기 PPTX를 자동 생성해 즉시 편집한다.
 */
export default function PptxEditorPanel({
  document: doc,
  canEdit,
  onUpdated,
  onSwitchOnlyOffice,
  onClose,
}: PptxEditorPanelProps) {
  const editorApiRef = useRef<PptxAsyncEditorApi | null>(null);
  const cmdAdapterRef = useRef<ChurchOfficeCommandAdapter | null>(null);
  const latestDocRef = useRef(doc);
  latestDocRef.current = doc;

  const [fileBytes, setFileBytes] = useState<Uint8Array | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("BetterOffice PPTX WASM 엔진을 준비하는 중...");
  const [onlyOfficeReady, setOnlyOfficeReady] = useState(false);

  const bundledFonts = useMemo(() => {
    const arial = resolveMetricCompatFace("Arial", false, false);
    const arialBold = resolveMetricCompatFace("Arial", true, false);
    return [arial, arialBold]
      .filter((f): f is NonNullable<typeof f> => Boolean(f))
      .map((face) => ({ face }));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadPptx = async () => {
      setLoading(true);
      setMessage("PPTX 프레젠테이션을 불러오는 중...");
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
          const PptxGenJS = (await import("pptxgenjs")).default;
          const pptx = new PptxGenJS();
          pptx.layout = "LAYOUT_WIDE";
          const slide = pptx.addSlide();
          slide.addText(doc.title, { x: 0.8, y: 1.5, w: 11.5, h: 1.2, fontSize: 36, bold: true });
          slide.addText("슬라이드 내용을 편집하세요.", { x: 0.8, y: 3.0, w: 11.5, h: 1.0, fontSize: 20 });
          bytes = (await pptx.write({ outputType: "uint8array" })) as Uint8Array;
        } else {
          bytes = new Uint8Array(buffer);
        }

        if (!cancelled) {
          setFileBytes(bytes);
          setMessage(`BetterOffice PPTX 준비 완료 (v${doc.version})`);
        }
      } catch (err) {
        if (!cancelled) {
          setMessage(err instanceof Error ? err.message : "PPTX 파일을 불러오지 못했습니다.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void loadPptx();
    return () => {
      cancelled = true;
    };
  }, [doc.id, doc.title, doc.version]);

  const persistBytes = useCallback(
    async (bytes: Uint8Array) => {
      const current = latestDocRef.current;
      setSaving(true);
      setMessage("PPTX 저장 중...");
      try {
        const res = await workspaceApi.saveDocumentBytes(current.id, bytes, {
          expectedEtag: current.remote_etag,
          note: "BetterOffice PPTX 저장",
        });
        latestDocRef.current = res.document;
        onUpdated(res.document);
        setMessage(`저장 완료 (v${res.document.version})`);
      } catch (err) {
        setMessage(err instanceof Error ? err.message : "PPTX 저장 실패");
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
      const bytes = await api.save();
      if (bytes) {
        await persistBytes(bytes);
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "PPTX 내보내기 실패");
      setSaving(false);
    }
  };

  return (
    <section className="bg-white rounded-2xl border-2 border-amber-200 overflow-hidden shadow-sm">
      <div className="px-4 py-3 bg-amber-50/70 border-b border-amber-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-amber-600 text-white text-xs font-bold">
              BetterOffice PPTX
            </span>
            <h2 className="font-bold text-slate-900">{doc.title}</h2>
            <span className="text-xs text-slate-500">v{doc.version}</span>
          </div>
          <p className="text-xs text-amber-900 mt-0.5">{message}</p>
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
                className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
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

      {loading || !fileBytes ? (
        <div className="p-12 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          BetterOffice PPTX WASM 엔진을 불러오는 중...
        </div>
      ) : (
        <div className="w-full h-[72vh] min-h-[560px]">
          <PptxEditor
            file={fileBytes}
            fonts={bundledFonts}
            fileName={`${doc.title}.pptx`}
            readOnly={!canEdit}
            downloadOnSave={false}
            onReady={(api) => {
              editorApiRef.current = api;
              cmdAdapterRef.current = createBetterOfficeCommandAdapter(
                "betteroffice-pptx",
                (api as unknown as { commands?: Record<string, unknown> }).commands || null
              );
            }}
            onSave={(bytes) => {
              void persistBytes(bytes);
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
