import { useOfficeFile } from "./useOfficeFile";
import ko from "@betteroffice/docx-i18n/ko";
import { useEffect, useRef, useState } from "react";
import { DocxEditor, type DocxEditorRef } from "@betteroffice/docx-react";
import "@betteroffice/docx-react/styles.css";
import { Loader2 } from "lucide-react";
import { useOfficeStorage } from "../adapters/office/storage";
import {
  createBetterOfficeCommandAdapter,
  type ChurchOfficeCommandAdapter,
} from "../adapters/office/commandAdapter";
import { OfficeRibbon, OfficeStatusBar } from "./OfficeRibbon";
import type { OfficeDocumentItem } from "../types/workspace";

interface DocxEditorPanelProps {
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
 * BetterOffice Rust/WASM DOCX 공식 React 에디터 (@betteroffice/docx-react@0.6.1, Apache-2.0).
 * 빈 신규 문서는 docx(MIT)로 유효한 초기 OOXML을 자동 생성해 즉시 편집할 수 있다.
 */
export default function DocxEditorPanel({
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
}: DocxEditorPanelProps) {
  const editorApiRef = useRef<DocxEditorRef | null>(null);
  const workspaceApi = useOfficeStorage();
  const [commands, setCommands] = useState<ChurchOfficeCommandAdapter | null>(null);

  const [docBytes, setDocBytes] = useState<Uint8Array | null>(null);
  const [loading, setLoading] = useState(true);
  const { message, setMessage, failed, setFailed, saving, savedVersion, write, reportError } =
    useOfficeFile(doc, "DOCX", canEdit, async () => editorApiRef.current?.save(), onUpdated);
  const [onlyOfficeReady, setOnlyOfficeReady] = useState(false);

  useEffect(() => {
    if (savedVersion.current === doc.version) return;
    savedVersion.current = null;
    let cancelled = false;
    const loadDocx = async () => {
      setFailed(false);
      setDocBytes(null);
      setCommands(null);
      editorApiRef.current = null;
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
    void loadDocx();
    return () => {
      cancelled = true;
    };
  }, [doc.id, doc.version]);

  return (
    <section
      className={
        fullScreen
          ? "bg-white flex flex-col flex-1 min-h-0 h-full w-full overflow-hidden"
          : "bg-white rounded-2xl border-2 border-blue-200 overflow-hidden shadow-sm flex flex-col h-[calc(100vh-140px)] min-h-[640px]"
      }
    >
      <OfficeRibbon
        docTypeBadge="DOCX"
        badgeColorClass="bg-blue-600"
        title={doc.title}
        version={doc.version}
        engineLabel="BetterOffice DOCX WASM (0.6.1)"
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

      {loading || !docBytes ? (
        <div className="flex-1 min-h-0 p-12 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
          {loading && <Loader2 className="w-4 h-4 animate-spin" />}
          {message}
        </div>
      ) : (
        <div className="flex-1 min-h-0 w-full overflow-hidden">
          <DocxEditor
            className="w-full h-full"
            style={{ width: "100%", height: "100%" }}
            documentBuffer={docBytes}
            fileName={`${doc.title}.docx`}
            i18n={ko}
            readOnly={!canEdit}
            mode={canEdit ? "editing" : "viewing"}
            downloadOnSave={false}
            onReady={(api) => {
              editorApiRef.current = api;
              setMessage("편집기 준비 완료");
              setCommands(createBetterOfficeCommandAdapter(
                "betteroffice-docx",
                api.commands
              ));
            }}
            onSave={(buf) => void write("save", buf)}
            onError={(err) => {
              reportError(err);
            }}
          />
        </div>
      )}

      <OfficeStatusBar
        storageLabel={"워크스페이스"}
        engineLabel="BetterOffice DOCX WASM (Apache-2.0)"
        version={doc.version}
        canEdit={canEdit}
      />
    </section>
  );
}
