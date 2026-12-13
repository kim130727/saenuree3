import { useCallback, useEffect, useRef, useState } from "react";
import { DocxEditor, type DocxEditorRef } from "@betteroffice/docx-react";
import "@betteroffice/docx-react/styles.css";
import { Loader2 } from "lucide-react";
import { workspaceApi } from "../api/client";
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
        loading={loading}
        statusTone={loading || saving ? "working" : "ok"}
        statusMessage={message}
        commandAdapter={cmdAdapterRef.current}
        downloadUrl={`/api/v1/documents/${doc.id}/download/`}
        onSave={() => void handleHostSave()}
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
          <Loader2 className="w-4 h-4 animate-spin" />
          BetterOffice DOCX WASM 엔진을 불러오는 중...
        </div>
      ) : (
        <div className="flex-1 min-h-0 w-full overflow-hidden">
          <DocxEditor
            className="w-full h-full"
            style={{ width: "100%", height: "100%" }}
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

      <OfficeStatusBar
        engineLabel="BetterOffice DOCX WASM (Apache-2.0)"
        version={doc.version}
        canEdit={canEdit}
      />
    </section>
  );
}
