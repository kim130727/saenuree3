import { useOfficeFile } from "./useOfficeFile";
import ko from "@betteroffice/xlsx-i18n/ko";
import { useEffect, useRef, useState } from "react";
import { XlsxEditor, type XlsxAsyncEditorApi } from "@betteroffice/xlsx-react";
import { Loader2 } from "lucide-react";
import { useOfficeStorage } from "../adapters/office/storage";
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
  const workspaceApi = useOfficeStorage();
  const [commands, setCommands] = useState<ChurchOfficeCommandAdapter | null>(null);

  const [fileBytes, setFileBytes] = useState<Uint8Array | null>(null);
  const [loading, setLoading] = useState(true);
  const { message, setMessage, failed, setFailed, saving, savedVersion, write, reportError } =
    useOfficeFile(doc, "XLSX", canEdit, async () => editorApiRef.current?.save(), onUpdated);

  useEffect(() => {
    if (savedVersion.current === doc.version) return;
    savedVersion.current = null;
    let cancelled = false;
    const loadXlsx = async () => {
      setFailed(false);
      setFileBytes(null);
      setCommands(null);
      editorApiRef.current = null;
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
          setMessage("편집기를 초기화하는 중...");
        }
      } catch (err) {
        if (!cancelled) {
          reportError(err);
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
        loading={loading || !commands}
        statusTone={failed ? "error" : loading || saving || !commands ? "working" : "ok"}
        statusMessage={message}
        commandAdapter={commands}
        onDownload={() => void write("original")}
        onCopy={() => void write("copy")}
        onSave={() => void write("save")}
        onSubmitApproval={onSubmitApproval}
        onCreateNew={onCreateNew}
        onRename={onRename}
        onDelete={onDelete}
        onClose={onClose}
        compact={fullScreen}
      />

      {loading || !fileBytes ? (
        <div className="flex-1 min-h-0 p-12 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
          {loading && <Loader2 className="w-4 h-4 animate-spin" />}
          {message}
        </div>
      ) : (
        <div className="flex-1 min-h-0 w-full overflow-hidden">
          <XlsxEditor
            className="w-full h-full"
            style={{ width: "100%", height: "100%" }}
            file={fileBytes}
            fileName={`${doc.title}.xlsx`}
            i18n={ko}
            readOnly={!canEdit}
            downloadOnSave={false}
            onReady={(api) => {
              editorApiRef.current = api;
              setMessage("편집기 준비 완료");
              setCommands(createBetterOfficeCommandAdapter(
                "betteroffice-xlsx",
                api.commands
              ));
            }}
            onSave={(bytes) => void write("save", bytes)}
            onError={(err) => {
              reportError(err);
            }}
          />
        </div>
      )}

      <OfficeStatusBar
        storageLabel={"워크스페이스"}
        engineLabel="BetterOffice XLSX WASM (Apache-2.0)"
        version={doc.version}
        canEdit={canEdit}
      />
    </section>
  );
}
