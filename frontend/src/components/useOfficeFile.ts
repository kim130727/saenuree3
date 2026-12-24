import { useRef, useState } from "react";
import { useOfficeStorage } from "../adapters/office/storage";
import type { OfficeDocumentItem } from "../types/workspace";

type Binary = ArrayBuffer | Uint8Array;

function download(data: Binary, title: string, extension: string) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob([new Uint8Array(data)]));
  link.download = title.toLowerCase().endsWith("." + extension) ? title : title + "." + extension;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function useOfficeFile(
  doc: OfficeDocumentItem,
  format: "DOCX" | "XLSX" | "PPTX",
  canEdit: boolean,
  serialize: () => Promise<Binary | null | undefined>,
  onUpdated: (doc: OfficeDocumentItem) => void,
) {
  const workspaceApi = useOfficeStorage();
  const [message, setMessage] = useState("편집기 준비 중...");
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const savedVersion = useRef<number | null>(null);
  const latest = useRef(doc);
  latest.current = doc;

  function reportError(error: unknown) {
    setFailed(true);
    setMessage(error instanceof Error ? error.message : "파일 처리에 실패했습니다.");
  }

  async function write(mode: "save" | "copy" | "original", supplied?: Binary) {
    if (pending.current || (!canEdit && mode !== "original")) return;
    pending.current = true;
    setSaving(true);
    setFailed(false);
    setMessage(mode === "save" ? "저장 중..." : "다운로드 준비 중...");
    const current = latest.current;
    try {
      const data = mode === "original" ? (await workspaceApi.getDocumentBytes(current.id)).buffer
        : supplied ?? await serialize();
      if (!data?.byteLength) throw new Error(mode === "original"
        ? "아직 저장된 원본이 없습니다." : "파일을 생성하지 못했습니다.");
      if (mode !== "save") {
        download(data, current.title, format.toLowerCase());
        setMessage(mode === "original" ? "저장된 원본 다운로드" : "현재 편집본 다운로드");
        return;
      }
      const { document } = await workspaceApi.saveDocumentBytes(current.id,
        data instanceof Uint8Array ? data : new Uint8Array(data),
        { expectedEtag: current.remote_etag, note: `BetterOffice ${format} 저장` });
      // Acknowledging our own write must not remount the editor or discard later edits.
      savedVersion.current = document.version;
      latest.current = document;
      onUpdated(document);
      setMessage(`저장 완료 (v${document.version})`);
    } catch (error) {
      reportError(error);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return { message, setMessage, failed, setFailed, saving, savedVersion, write, reportError };
}
