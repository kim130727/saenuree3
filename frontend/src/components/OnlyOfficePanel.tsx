import { useEffect, useRef, useState } from "react";
import { Loader2, X } from "lucide-react";
import { workspaceApi } from "../api/client";
import type { OfficeDocumentItem } from "../types/workspace";

interface OnlyOfficePanelProps {
  document: OfficeDocumentItem;
  fullScreen?: boolean;
  onClose: () => void;
}

declare global {
  interface Window {
    DocsAPI?: {
      DocEditor: new (elementId: string, config: Record<string, unknown>) => { destroyEditor?: () => void };
    };
  }
}

/**
 * Phase 5: ONLYOFFICE DocumentServer 외부 어댑터 (AGPL 소스 비결합, 공식 api.js 동적 로드).
 */
export default function OnlyOfficePanel({
  document: doc,
  fullScreen = false,
  onClose,
}: OnlyOfficePanelProps) {
  const editorInstanceRef = useRef<{ destroyEditor?: () => void } | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("ONLYOFFICE DocumentServer 연결 중...");
  const containerId = `onlyoffice-editor-${doc.id}`;

  useEffect(() => {
    let cancelled = false;
    const mount = async () => {
      try {
        const res = await workspaceApi.getOnlyOfficeConfig(doc.id);
        if (!res.configured || !res.script_url || !res.config) {
          if (!cancelled) {
            setStatus("error");
            setMessage(res.detail || "ONLYOFFICE_SERVER_URL이 설정되지 않았습니다.");
          }
          return;
        }

        await new Promise<void>((resolve, reject) => {
          if (window.DocsAPI?.DocEditor) {
            resolve();
            return;
          }
          const script = document.createElement("script");
          script.src = res.script_url!;
          script.async = true;
          script.onload = () => resolve();
          script.onerror = () => reject(new Error("ONLYOFFICE api.js 스크립트를 불러오지 못했습니다."));
          document.head.appendChild(script);
        });

        if (cancelled) return;
        if (!window.DocsAPI?.DocEditor) {
          throw new Error("ONLYOFFICE DocsAPI 초기화 실패");
        }
        editorInstanceRef.current = new window.DocsAPI.DocEditor(containerId, res.config);
        setStatus("ready");
      } catch (err) {
        if (!cancelled) {
          setStatus("error");
          setMessage(err instanceof Error ? err.message : "ONLYOFFICE 연결 실패");
        }
      }
    };
    void mount();

    return () => {
      cancelled = true;
      editorInstanceRef.current?.destroyEditor?.();
      editorInstanceRef.current = null;
    };
  }, [doc.id, containerId]);

  return (
    <section
      className={
        fullScreen
          ? "bg-white flex flex-col flex-1 min-h-0 h-full w-full overflow-hidden"
          : "bg-white rounded-2xl border-2 border-sky-200 overflow-hidden shadow-sm flex flex-col h-[calc(100vh-140px)] min-h-[640px]"
      }
    >
      {!fullScreen && (
        <div className="px-4 py-2.5 bg-sky-50 border-b border-sky-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-sky-600 text-white text-xs font-bold">ONLYOFFICE</span>
            <h2 className="font-bold text-slate-900">{doc.title}</h2>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {status === "loading" && (
        <div className="p-4 text-center text-sm text-slate-500 flex items-center justify-center gap-2 shrink-0">
          <Loader2 className="w-4 h-4 animate-spin" />
          {message}
        </div>
      )}
      {status === "error" && <div className="p-8 text-center text-sm text-rose-700">{message}</div>}
      <div id={containerId} className="flex-1 min-h-0 w-full" />
    </section>
  );
}
