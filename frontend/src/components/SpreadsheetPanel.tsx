import { useCallback, useEffect, useRef, useState } from "react";
import { XlsxEditor, type XlsxAsyncEditorApi } from "@betteroffice/xlsx-react";
import { Loader2 } from "lucide-react";
import { workspaceApi } from "../api/client";
import {
  createBetterOfficeCommandAdapter,
  type ChurchOfficeCommandAdapter,
} from "../adapters/office/commandAdapter";
import { OfficeRibbon, OfficeStatusBar } from "./OfficeRibbon";
import type { OfficeDocumentItem } from "../types/workspace";

interface SpreadsheetPanelProps {
  document: OfficeDocumentItem;
  canEdit: boolean;
  fullScreen?: boolean;
  onUpdated: (updated: OfficeDocumentItem) => void;
  onSubmitApproval?: () => void;
  onCreateNew?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
  onClose: () => void;
}

/**
 * BetterOffice Rust/WASM XLSX 공식 React 에디터 (@betteroffice/xlsx-react@0.6.1, Apache-2.0).
 * 빈 신규 통합 문서는 ExcelJS(MIT)로 유효한 초기 XLSX를 자동 생성해 즉시 편집한다.
 */
export default function SpreadsheetPanel({
  document: doc,
  canEdit,
  fullScreen = false,
  onUpdated,
  onSubmitApproval,
  onCreateNew,
  onRename,
  onDelete,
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
    <section
      className={
        fullScreen
          ? "bg-white flex flex-col flex-1 min-h-0 h-full w-full overflow-hidden"
          : "bg-white rounded-2xl border-2 border-emerald-200 overflow-hidden shadow-sm flex flex-col h-[calc(100vh-140px)] min-h-[640px]"
      }
    >
      <OfficeRibbon
        docTypeBadge="XLSX"
        badgeColorClass="bg-emerald-600"
        title={doc.title}
        version={doc.version}
        engineLabel="BetterOffice XLSX WASM (0.6.1)"
        canEdit={canEdit}
        saving={saving}
        loading={loading}
        statusTone={loading || saving ? "working" : "ok"}
        statusMessage={message}
        commandAdapter={cmdAdapterRef.current}
        downloadUrl={`/api/v1/documents/${doc.id}/download/`}
        onSave={() => void handleHostSave()}
        onSubmitApproval={onSubmitApproval}
        onCreateNew={onCreateNew}
        onRename={onRename}
        onDelete={onDelete}
        onClose={onClose}
        compact={fullScreen}
      />

      {loading || !fileBytes ? (
        <div className="flex-1 min-h-0 p-12 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          BetterOffice XLSX WASM 엔진을 불러오는 중...
        </div>
      ) : (
        <div className="flex-1 min-h-0 w-full overflow-hidden">
          <XlsxEditor
            className="w-full h-full"
            style={{ width: "100%", height: "100%" }}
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

      <OfficeStatusBar
        engineLabel="BetterOffice XLSX WASM (Apache-2.0)"
        version={doc.version}
        canEdit={canEdit}
      />
    </section>
  );
}
