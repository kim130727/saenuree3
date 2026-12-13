import { useCallback, useEffect, useRef, useState } from "react";
import { workspaceApi } from "../api/client";
import { RhwpOfficeAdapter } from "../adapters/office/rhwpAdapter";
import { OfficeRibbon, OfficeStatusBar } from "./OfficeRibbon";
import type { OfficeDocumentItem } from "../types/workspace";

interface HwpEditorPanelProps {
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

export default function HwpEditorPanel({
  document: doc,
  canEdit,
  fullScreen = false,
  onUpdated,
  onSubmitApproval,
  onCreateNew,
  onRename,
  onDelete,
  onClose,
}: HwpEditorPanelProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const adapterRef = useRef<RhwpOfficeAdapter | null>(null);
  const latestDocRef = useRef<OfficeDocumentItem>(doc);
  latestDocRef.current = doc;

  const [status, setStatus] = useState<"loading" | "ready" | "saving" | "error">("loading");
  const [message, setMessage] = useState("한글 웹 에디터(@rhwp/editor)를 불러오는 중...");
  const [autoSaveEnabled, setAutoSaveEnabled] = useState(true);
  const [detectedFields, setDetectedFields] = useState<string[]>([]);
  const [verifyInfo, setVerifyInfo] = useState<string>("");
  const [lastSavedAt, setLastSavedAt] = useState<string>("");

  const templateBindings = doc.metadata_json?.field_bindings;
  const hasTemplateBindings = Boolean(
    templateBindings && Object.keys(templateBindings).length > 0
  );

  const handleApplyTemplateBindings = async () => {
    const adapter = adapterRef.current;
    if (!adapter || !templateBindings) return;
    setMessage("템플릿 데이터를 한글 누름틀에 자동 입력 중...");
    try {
      await adapter.setFieldValuesBatch(templateBindings);
      setMessage(`누름틀 ${Object.keys(templateBindings).length}건 자동 입력 완료 (저장 버튼을 눌러 반영하세요)`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "누름틀 자동 입력에 실패했습니다.");
    }
  };

  const performSave = useCallback(
    async (isAuto: boolean) => {
      const adapter = adapterRef.current;
      const current = latestDocRef.current;
      if (!adapter || !canEdit) return;

      setStatus("saving");
      setMessage(isAuto ? "자동 저장 중..." : "저장 중...");
      try {
        const format = current.doc_type === "HWP" ? "hwp" : "hwpx";
        const bytes = await adapter.saveBytes(format);
        const res = await workspaceApi.saveDocumentBytes(current.id, bytes, {
          expectedEtag: current.remote_etag,
          note: isAuto ? "rhwp 자동 저장" : "rhwp 수동 저장",
        });
        // 서버 영속화 성공 이후에만 Studio에 저장 완료 통지(IndexedDB 복구본 정리)
        await adapter.notifyHostSaved(`${res.document.title}.${format}`);
        latestDocRef.current = res.document;
        onUpdated(res.document);
        setLastSavedAt(new Date().toLocaleTimeString("ko-KR"));
        setStatus("ready");
        setMessage(`저장 완료 (v${res.document.version})`);
      } catch (err) {
        setStatus("error");
        setMessage(err instanceof Error ? err.message : "문서 저장에 실패했습니다.");
      }
    },
    [canEdit, onUpdated]
  );

  useEffect(() => {
    let cancelled = false;
    const adapter = new RhwpOfficeAdapter();
    adapterRef.current = adapter;

    const init = async () => {
      if (!containerRef.current) return;
      setStatus("loading");
      setMessage("한글 웹 에디터(@rhwp/editor) 초기화 중...");
      try {
        await adapter.mount(containerRef.current, { height: "100%" });
        if (cancelled) {
          adapter.dispose();
          return;
        }

        const ext = doc.doc_type === "HWP" ? "hwp" : "hwpx";
        const { buffer } = await workspaceApi.getDocumentBytes(doc.id);
        if (cancelled) {
          adapter.dispose();
          return;
        }

        await adapter.open(buffer, `${doc.title}.${ext}`);
        const fields = await adapter.getFields();
        if (!cancelled) {
          setDetectedFields(fields);
          setStatus("ready");
          setMessage(
            buffer.byteLength === 0
              ? "새 한글 문서가 준비되었습니다. 편집 후 저장 버튼을 눌러주세요."
              : `문서 로드 완료 (v${doc.version})`
          );
        }
      } catch (err) {
        if (!cancelled) {
          setStatus("error");
          setMessage(
            err instanceof Error
              ? `한글 에디터 로드 오류: ${err.message}`
              : "한글 에디터를 불러오지 못했습니다."
          );
        }
      }
    };

    void init();

    return () => {
      cancelled = true;
      adapter.dispose();
      adapterRef.current = null;
    };
    // doc.id가 바뀔 때만 에디터 재마운트 (컨테이너 이동 금지 원칙 준수)
  }, [doc.id]);

  // 20초 주기 dirty 감지 자동 저장
  useEffect(() => {
    if (!autoSaveEnabled || !canEdit || status !== "ready") return;
    const timer = window.setInterval(async () => {
      const adapter = adapterRef.current;
      if (!adapter) return;
      const state = await adapter.getDocumentState();
      if (state?.dirty) {
        await performSave(true);
      }
    }, 20000);
    return () => window.clearInterval(timer);
  }, [autoSaveEnabled, canEdit, status, performSave]);

  const handlePrintPdf = async () => {
    const adapter = adapterRef.current;
    if (!adapter) return;
    setMessage("인쇄 / PDF 미리보기 생성 중...");
    try {
      const htmlBlob = await adapter.export("pdf");
      const url = URL.createObjectURL(htmlBlob);
      const win = window.open(url, "_blank", "noopener,noreferrer");
      if (win) {
        win.addEventListener("load", () => {
          win.print();
          setTimeout(() => URL.revokeObjectURL(url), 60000);
        });
      }
      setMessage("인쇄/PDF 창을 열었습니다.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "PDF 내보내기에 실패했습니다.");
    }
  };

  const handleVerifyFidelity = async () => {
    const adapter = adapterRef.current;
    if (!adapter) return;
    setVerifyInfo("원본 서식 보존 검증 중...");
    try {
      const result = await adapter.verifyRoundTrip();
      if (result.recovered && result.pageCountBefore === result.pageCountAfter) {
        setVerifyInfo(
          `검증 통과 (${result.pageCountAfter}페이지, ${(result.bytesLen / 1024).toFixed(1)} KB)`
        );
      } else {
        setVerifyInfo(
          `주의 필요: 저장 전 ${result.pageCountBefore}쪽 → 재로드 ${result.pageCountAfter}쪽`
        );
      }
    } catch (err) {
      setVerifyInfo(err instanceof Error ? err.message : "검증 호출 실패");
    }
  };

  return (
    <section
      className={
        fullScreen
          ? "bg-white flex flex-col flex-1 min-h-0 h-full w-full overflow-hidden"
          : "bg-white rounded-2xl border-2 border-indigo-200 overflow-hidden shadow-sm flex flex-col h-[calc(100vh-140px)] min-h-[640px]"
      }
    >
      <OfficeRibbon
        docTypeBadge={doc.doc_type}
        badgeColorClass="bg-indigo-600"
        title={doc.title}
        version={doc.version}
        engineLabel="@rhwp/editor WASM (0.9.2)"
        canEdit={canEdit}
        saving={status === "saving"}
        loading={status === "loading"}
        statusTone={
          status === "loading" || status === "saving"
            ? "working"
            : status === "error"
            ? "error"
            : "ok"
        }
        statusMessage={`${message}${lastSavedAt ? ` (${lastSavedAt})` : ""}${verifyInfo ? ` · ${verifyInfo}` : ""}`}
        downloadUrl={`/api/v1/documents/${doc.id}/download/`}
        onSave={() => void performSave(false)}
        onVerify={() => void handleVerifyFidelity()}
        onPrint={() => void handlePrintPdf()}
        onApplyFields={hasTemplateBindings ? () => void handleApplyTemplateBindings() : undefined}
        onSubmitApproval={onSubmitApproval}
        onCreateNew={onCreateNew}
        onRename={onRename}
        onDelete={onDelete}
        onClose={onClose}
        compact={fullScreen}
        extraControls={
          canEdit ? (
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 ml-2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSaveEnabled}
                onChange={(e) => setAutoSaveEnabled(e.target.checked)}
                className="rounded border-slate-300"
              />
              자동 저장
            </label>
          ) : null
        }
      />

      {/* 누름틀 필드 감지 요약 (Phase 3 템플릿 바인딩 기반) */}
      {detectedFields.length > 0 && (
        <div className="px-4 py-1.5 bg-indigo-50/70 border-b border-indigo-100 text-xs text-indigo-800 flex flex-wrap items-center gap-2 shrink-0">
          <span className="font-semibold">감지된 누름틀 필드 ({detectedFields.length}):</span>
          {detectedFields.slice(0, 12).map((field) => (
            <span key={field} className="px-2 py-0.5 rounded bg-white border border-indigo-200">
              {field}
            </span>
          ))}
        </div>
      )}

      {/* @rhwp/editor iframe 컨테이너 */}
      <div
        ref={containerRef}
        className="flex-1 min-h-0 w-full bg-white [&>iframe]:w-full [&>iframe]:h-full [&>iframe]:block"
      />

      <OfficeStatusBar
        engineLabel="@rhwp/editor WASM (MIT)"
        version={doc.version}
        canEdit={canEdit}
        extraText={autoSaveEnabled ? "자동 저장 활성 (20초)" : "수동 저장"}
      />
    </section>
  );
}
