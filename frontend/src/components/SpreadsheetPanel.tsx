import { useCallback, useEffect, useRef, useState } from "react";
import { XlsxEditor, type XlsxAsyncEditorApi } from "@betteroffice/xlsx-react";
import { Download, Loader2, Redo2, Save, Undo2, X } from "lucide-react";
import { workspaceApi } from "../api/client";
import {
  createBetterOfficeCommandAdapter,
  type ChurchOfficeCommandAdapter,
} from "../adapters/office/commandAdapter";
import type { OfficeDocumentItem } from "../types/workspace";

interface SpreadsheetPanelProps {
  document: OfficeDocumentItem;
  canEdit: boolean;
  onUpdated: (updated: OfficeDocumentItem) => void;
  onClose: () => void;
}

/**
 * BetterOffice Rust/WASM XLSX 공식 React 에디터 (@betteroffice/xlsx-react@0.6.1, Apache-2.0).
 * 빈 신규 통합 문서는 ExcelJS(MIT)로 유효한 초기 XLSX를 자동 생성해 즉시 편집한다.
 */
export default function SpreadsheetPanel({
  document: doc,
  canEdit,
  onUpdated,
  onClose,
}: SpreadsheetPanelProps) {
  const editorApiRef = useRef<XlsxAsyncEditorApi | null>(null);
  const cmdAdapterRef = useRef<ChurchOfficeCommandAdapter | null>(null);
  const latestDocRef = useRef(doc);
  latestDocRef.current = doc;

  const [fileBytes, setFileBytes] = useState<Uint8Array | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("BetterOffice XLSX WASM 엔진을 준비하는 중...");

  useEffect(() => {
    let cancelled = false;
    const loadXlsx = async () => {
      setLoading(true);
      setMessage("XLSX 스프레드시트를 불러오는 중...");
      try {
        const { buffer } = await workspaceApi.getDocumentBytes(doc.id);
        let bytes: Uint8Array;
        if (buffer.byteLength === 0) {
          const ExcelJS = (await import("exceljs")).default;
          const wb = new ExcelJS.Workbook();
          const ws = wb.addWorksheet("Sheet1");
          ws.addRow(["항목", "부서", "예산(원)", "지출(원)", "비고"]);
          ws.addRow(["", "", 0, 0, ""]);
          const out = await wb.xlsx.writeBuffer();
          bytes = new Uint8Array(out);
        } else {
          bytes = new Uint8Array(buffer);
        }

        if (!cancelled) {
          setFileBytes(bytes);
          setMessage(`BetterOffice XLSX 준비 완료 (v${doc.version})`);
        }
      } catch (err) {
        if (!cancelled) {
          setMessage(err instanceof Error ? err.message : "XLSX 로드 실패");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void loadXlsx();
    return () => {
      cancelled = true;
    };
  }, [doc.id, doc.version]);

  const persistBytes = useCallback(
    async (bytes: Uint8Array) => {
      const current = latestDocRef.current;
      setSaving(true);
      setMessage("XLSX 저장 중...");
      try {
        const res = await workspaceApi.saveDocumentBytes(current.id, bytes, {
          expectedEtag: current.remote_etag,
          note: "BetterOffice XLSX 저장",
        });
        latestDocRef.current = res.document;
        onUpdated(res.document);
        setMessage(`저장 완료 (v${res.document.version})`);
      } catch (err) {
        setMessage(err instanceof Error ? err.message : "XLSX 저장 실패");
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
      setMessage(err instanceof Error ? err.message : "XLSX 내보내기 실패");
      setSaving(false);
    }
  };

  return (
    <section className="bg-white rounded-2xl border-2 border-emerald-200 overflow-hidden shadow-sm">
      <div className="px-4 py-3 bg-emerald-50/70 border-b border-emerald-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-xs font-bold">
              BetterOffice XLSX
            </span>
            <h2 className="font-bold text-slate-900">{doc.title}</h2>
            <span className="text-xs text-slate-500">v{doc.version}</span>
          </div>
          <p className="text-xs text-emerald-800 mt-0.5">{message}</p>
        </div>

        <div className="flex items-center gap-2">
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
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? "저장 중..." : "저장"}
              </button>
            </>
          )}
          <a
            href={`/api/v1/documents/${doc.id}/download/`}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium inline-flex items-center gap-1"
          >
            <Download className="w-3.5 h-3.5" />
            다운로드
          </a>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {loading || !fileBytes ? (
        <div className="p-12 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          BetterOffice XLSX WASM 엔진을 불러오는 중...
        </div>
      ) : (
        <div className="w-full h-[72vh] min-h-[560px]">
          <XlsxEditor
            file={fileBytes}
            fileName={`${doc.title}.xlsx`}
            readOnly={!canEdit}
            downloadOnSave={false}
            onReady={(api) => {
              editorApiRef.current = api;
              cmdAdapterRef.current = createBetterOfficeCommandAdapter(
                "betteroffice-xlsx",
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
