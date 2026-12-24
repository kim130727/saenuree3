import { useOfficeFile } from "./useOfficeFile";
import ko from "@betteroffice/pptx-i18n/ko";
import { useEffect, useMemo, useRef, useState } from "react";
import { PptxEditor, type PptxAsyncEditorApi } from "@betteroffice/pptx-react";
import { resolveMetricCompatFace } from "@betteroffice/fonts";
import { Loader2 } from "lucide-react";
import { useOfficeStorage } from "../adapters/office/storage";
import {
  createBetterOfficeCommandAdapter,
  type ChurchOfficeCommandAdapter,
} from "../adapters/office/commandAdapter";
import { OfficeRibbon, OfficeStatusBar } from "./OfficeRibbon";
import type { OfficeDocumentItem } from "../types/workspace";

interface PptxEditorPanelProps {
  document: OfficeDocumentItem;
  canEdit: boolean;
  fullScreen?: boolean;
  onUpdated: (updated: OfficeDocumentItem) => void;
  onSubmitApproval?: () => void;
  onSwitchOnlyOffice?: () => void;
  onCreateNew?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
  onClose: () => void;
}

/**
 * BetterOffice Rust/WASM PPTX 공식 React 에디터 (@betteroffice/pptx-react@0.6.1, Apache-2.0).
 * 빈 신규 프레젠테이션은 PptxGenJS(MIT)로 유효한 초기 PPTX를 자동 생성해 즉시 편집한다.
 */
export default function PptxEditorPanel({
  document: doc,
  canEdit,
  fullScreen = false,
  onUpdated,
  onSubmitApproval,
  onSwitchOnlyOffice,
  onCreateNew,
  onRename,
  onDelete,
  onClose,
}: PptxEditorPanelProps) {
  const editorApiRef = useRef<PptxAsyncEditorApi | null>(null);
  const workspaceApi = useOfficeStorage();
  const [commands, setCommands] = useState<ChurchOfficeCommandAdapter | null>(null);

  const [fileBytes, setFileBytes] = useState<Uint8Array | null>(null);
  const [loading, setLoading] = useState(true);
  const { message, setMessage, failed, setFailed, saving, savedVersion, write, reportError } =
    useOfficeFile(doc, "PPTX", canEdit, async () => editorApiRef.current?.save(), onUpdated);
  const [onlyOfficeReady, setOnlyOfficeReady] = useState(false);

  const bundledFonts = useMemo(() => {
    const arial = resolveMetricCompatFace("Arial", false, false);
    const arialBold = resolveMetricCompatFace("Arial", true, false);
    return [arial, arialBold]
      .filter((f): f is NonNullable<typeof f> => Boolean(f))
      .map((face) => ({ face }));
  }, []);

  useEffect(() => {
    if (savedVersion.current === doc.version) return;
    savedVersion.current = null;
    let cancelled = false;
    const loadPptx = async () => {
      setFailed(false);
      setFileBytes(null);
      setCommands(null);
      editorApiRef.current = null;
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
    void loadPptx();
    return () => {
      cancelled = true;
    };
  }, [doc.id, doc.version]);

  return (
    <section
      className={
        fullScreen
          ? "bg-white flex flex-col flex-1 min-h-0 h-full w-full overflow-hidden"
          : "bg-white rounded-2xl border-2 border-amber-200 overflow-hidden shadow-sm flex flex-col h-[calc(100vh-140px)] min-h-[640px]"
      }
    >
      <OfficeRibbon
        docTypeBadge="PPTX"
        badgeColorClass="bg-amber-600"
        title={doc.title}
        version={doc.version}
        engineLabel="BetterOffice PPTX WASM (0.6.1)"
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
        onSwitchOnlyOffice={onlyOfficeReady ? onSwitchOnlyOffice : undefined}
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
          <PptxEditor
            className="w-full h-full"
            style={{ width: "100%", height: "100%" }}
            file={fileBytes}
            fonts={bundledFonts}
            fileName={`${doc.title}.pptx`}
            i18n={ko}
            readOnly={!canEdit}
            downloadOnSave={false}
            onReady={(api) => {
              editorApiRef.current = api;
              setMessage("편집기 준비 완료");
              setCommands(createBetterOfficeCommandAdapter(
                "betteroffice-pptx",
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
        engineLabel="BetterOffice PPTX WASM (Apache-2.0)"
        version={doc.version}
        canEdit={canEdit}
      />
    </section>
  );
}
