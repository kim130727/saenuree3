import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  FileCheck2,
  Loader2,
  Printer,
  Save,
  ShieldAlert,
  X,
} from "lucide-react";
import { workspaceApi } from "../api/client";
import { RhwpOfficeAdapter } from "../adapters/office/rhwpAdapter";
import type { OfficeDocumentItem } from "../types/workspace";

interface HwpEditorPanelProps {
  document: OfficeDocumentItem;
  canEdit: boolean;
  onUpdated: (updated: OfficeDocumentItem) => void;
  onClose: () => void;
}

export default function HwpEditorPanel({
  document: doc,
  canEdit,
  onUpdated,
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
    <section className="bg-white rounded-2xl border-2 border-indigo-200 overflow-hidden shadow-sm">
      {/* 상단 제어 바 */}
      <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-indigo-600 text-white text-xs font-bold">
              {doc.doc_type}
            </span>
            <h2 className="font-bold text-slate-900 truncate">{doc.title}</h2>
            <span className="text-xs text-slate-500">v{doc.version}</span>
          </div>
          <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
            {status === "loading" || status === "saving" ? (
              <span className="inline-flex items-center gap-1 text-indigo-700">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {message}
              </span>
            ) : status === "error" ? (
              <span className="inline-flex items-center gap-1 text-rose-700 font-medium">
                <ShieldAlert className="w-3.5 h-3.5" />
                {message}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {message}
                {lastSavedAt ? ` (${lastSavedAt})` : ""}
              </span>
            )}
            {verifyInfo && <span className="text-slate-700">· {verifyInfo}</span>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 mr-1 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSaveEnabled}
                onChange={(e) => setAutoSaveEnabled(e.target.checked)}
                className="rounded border-slate-300"
              />
              자동 저장
            </label>
          )}

          <button
            onClick={() => void handleVerifyFidelity()}
            disabled={status !== "ready"}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
            title="HWP 직렬화 및 자기 재로드 페이지 수 검증"
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            서식 검증
          </button>

          {canEdit && hasTemplateBindings && (
            <button
              onClick={() => void handleApplyTemplateBindings()}
              disabled={status !== "ready"}
              className="px-3 py-1.5 rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 text-indigo-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              title="DB에 저장된 템플릿 입력값을 문서 내 누름틀 필드에 일괄 반영"
            >
              누름틀 자동 입력
            </button>
          )}

          <button
            onClick={() => void handlePrintPdf()}
            disabled={status !== "ready"}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            PDF / 인쇄
          </button>

          <a
            href={`/api/v1/documents/${doc.id}/download/`}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium inline-flex items-center gap-1"
          >
            <Download className="w-3.5 h-3.5" />
            다운로드
          </a>

          {canEdit && (
            <button
              onClick={() => void performSave(false)}
              disabled={status !== "ready"}
              className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              저장
            </button>
          )}

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 cursor-pointer"
            aria-label="에디터 닫기"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 누름틀 필드 감지 요약 (Phase 3 템플릿 바인딩 기반) */}
      {detectedFields.length > 0 && (
        <div className="px-4 py-2 bg-indigo-50/70 border-b border-indigo-100 text-xs text-indigo-800 flex flex-wrap items-center gap-2">
          <span className="font-semibold">감지된 누름틀 필드 ({detectedFields.length}):</span>
          {detectedFields.slice(0, 12).map((field) => (
            <span key={field} className="px-2 py-0.5 rounded bg-white border border-indigo-200">
              {field}
            </span>
          ))}
        </div>
      )}

      {/* @rhwp/editor iframe 컨테이너 */}
      <div ref={containerRef} className="w-full h-[72vh] min-h-[540px] bg-white" />
    </section>
  );
}
