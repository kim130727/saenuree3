import { useState } from "react";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileCheck2,
  FilePlus2,
  Loader2,
  Pencil,
  Printer,
  Redo2,
  Save,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import type { ChurchOfficeCommandAdapter } from "../adapters/office/commandAdapter";

export interface OfficeRibbonProps {
  docTypeBadge: string;
  badgeColorClass: string;
  title: string;
  version: number;
  engineLabel: string;
  canEdit: boolean;
  saving?: boolean;
  loading?: boolean;
  statusTone?: "idle" | "working" | "ok" | "error";
  statusMessage: string;
  commandAdapter?: ChurchOfficeCommandAdapter | null;
  downloadUrl?: string;
  onSave?: () => void;
  onPrint?: () => void;
  onVerify?: () => void;
  onApplyFields?: () => void;
  onSubmitApproval?: () => void;
  onSwitchOnlyOffice?: () => void;
  onCreateNew?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
  onClose: () => void;
  extraControls?: React.ReactNode;
  compact?: boolean;
}

type RibbonTab = "home" | "file" | "review";

/**
 * GenOffice 스타일의 공통 리본 메뉴 (AI 사이드바 제외).
 * ChurchOfficeCommandAdapter 및 capability를 통해 지원되는 기능만 활성화하고,
 * 미지원 기능은 명시적으로 비활성화한다.
 */
export function OfficeRibbon({
  docTypeBadge,
  badgeColorClass,
  title,
  version,
  engineLabel,
  canEdit,
  saving = false,
  loading = false,
  statusTone = "ok",
  statusMessage,
  commandAdapter,
  downloadUrl,
  onSave,
  onPrint,
  onVerify,
  onApplyFields,
  onSubmitApproval,
  onSwitchOnlyOffice,
  onCreateNew,
  onRename,
  onDelete,
  onClose,
  extraControls,
  compact = false,
}: OfficeRibbonProps) {
  const [activeTab, setActiveTab] = useState<RibbonTab>("home");

  const caps = commandAdapter?.getCapabilities();
  const canUndo = Boolean(canEdit && caps?.supportsUndoRedo && !loading);
  const canRedo = Boolean(canEdit && caps?.supportsUndoRedo && !loading);
  const canSave = Boolean(canEdit && onSave && !loading && !saving);

  const ribbonCommands = (
    <div className="flex flex-wrap items-center gap-1.5">
      {activeTab === "home" && (
        <>
          <RibbonButton
            icon={<Save className="w-3.5 h-3.5" />}
            label={saving ? "저장 중..." : "저장"}
            primary
            disabled={!canSave}
            title={canSave ? "문서 저장" : "편집 권한이 없거나 준비 중"}
            onClick={onSave}
          />
          <div className="w-px h-5 bg-slate-200 mx-0.5" />
          <RibbonButton
            icon={<Undo2 className="w-3.5 h-3.5" />}
            label="실행 취소"
            disabled={!canUndo}
            title={canUndo ? "실행 취소 (Undo)" : "현재 엔진에서 Command Undo 미지원"}
            onClick={() => void commandAdapter?.undo()}
          />
          <RibbonButton
            icon={<Redo2 className="w-3.5 h-3.5" />}
            label="다시 실행"
            disabled={!canRedo}
            title={canRedo ? "다시 실행 (Redo)" : "현재 엔진에서 Command Redo 미지원"}
            onClick={() => void commandAdapter?.redo()}
          />
          {onApplyFields && (
            <>
              <div className="w-px h-5 bg-slate-200 mx-0.5" />
              <RibbonButton
                icon={<Sparkles className="w-3.5 h-3.5" />}
                label="누름틀 자동 입력"
                disabled={!canEdit || loading}
                onClick={onApplyFields}
              />
            </>
          )}
          {extraControls}
        </>
      )}

      {activeTab === "review" && (
        <>
          <RibbonButton
            icon={<FileCheck2 className="w-3.5 h-3.5" />}
            label="원본 서식 검증"
            disabled={!onVerify || loading}
            title={onVerify ? "직렬화 및 재로드 서식 보존 검증" : "현재 엔진에서 미지원"}
            onClick={onVerify}
          />
          <RibbonButton
            icon={<Printer className="w-3.5 h-3.5" />}
            label="PDF / 인쇄"
            disabled={!onPrint || loading}
            title={onPrint ? "인쇄용 PDF 미리보기" : "현재 엔진에서 미지원"}
            onClick={onPrint}
          />
          {onSwitchOnlyOffice && (
            <RibbonButton
              icon={<ExternalLink className="w-3.5 h-3.5" />}
              label="ONLYOFFICE 전환"
              onClick={onSwitchOnlyOffice}
            />
          )}
        </>
      )}

      {activeTab === "file" && (
        <>
          {onCreateNew && (
            <RibbonButton
              icon={<FilePlus2 className="w-3.5 h-3.5" />}
              label="새 파일"
              onClick={onCreateNew}
            />
          )}
          <RibbonButton
            icon={<Save className="w-3.5 h-3.5" />}
            label="로컬 저장"
            primary
            disabled={!canSave}
            onClick={onSave}
          />
          {onRename && (
            <RibbonButton
              icon={<Pencil className="w-3.5 h-3.5" />}
              label="이름 변경"
              disabled={!canEdit || loading}
              onClick={onRename}
            />
          )}
          {downloadUrl && (
            <a
              href={downloadUrl}
              className="px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              원본 다운로드
            </a>
          )}
          {onSubmitApproval && (
            <RibbonButton
              icon={<Send className="w-3.5 h-3.5" />}
              label="전자결재 상신"
              disabled={!canEdit || loading}
              onClick={onSubmitApproval}
            />
          )}
          {onDelete && (
            <>
              <div className="w-px h-5 bg-slate-200 mx-0.5" />
              <RibbonButton
                icon={<Trash2 className="w-3.5 h-3.5" />}
                label="문서 삭제"
                danger
                disabled={!canEdit || loading}
                onClick={onDelete}
              />
            </>
          )}
        </>
      )}
    </div>
  );

  const statusIndicator = (
    <div className="text-xs text-slate-500 flex items-center gap-1.5 min-w-0">
      {statusTone === "working" ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600 shrink-0" />
      ) : statusTone === "error" ? (
        <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0" />
      ) : (
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
      )}
      <span className={`truncate ${statusTone === "error" ? "text-rose-700 font-medium" : ""}`}>
        {statusMessage}
      </span>
    </div>
  );

  if (compact) {
    return (
      <div className="bg-white border-b border-slate-200 select-none shrink-0 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className={`px-2 py-0.5 rounded text-white text-[11px] font-bold shrink-0 ${badgeColorClass}`}>
            {docTypeBadge}
          </span>
          <span className="text-xs text-slate-500 shrink-0">v{version}</span>

          <div className="hidden sm:inline-flex items-center rounded-md bg-slate-100 p-0.5">
            {(
              [
                { key: "home", label: "홈" },
                { key: "review", label: "검토·서식" },
                { key: "file", label: "파일·결재" },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                className={`px-2.5 py-0.5 text-xs font-semibold rounded transition-colors cursor-pointer ${
                  activeTab === t.key
                    ? "bg-white text-indigo-700 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="w-px h-5 bg-slate-200 hidden sm:block" />
          {ribbonCommands}
        </div>

        {statusIndicator}
        <div className="sr-only">{engineLabel}</div>
      </div>
    );
  }

  return (
    <div className="bg-slate-50 border-b border-slate-200 select-none shrink-0">
      {/* 상단 타이틀 + 리본 탭 바 */}
      <div className="px-4 pt-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className={`px-2 py-0.5 rounded text-white text-[11px] font-bold shrink-0 ${badgeColorClass}`}>
            {docTypeBadge}
          </span>
          <h2 className="font-bold text-slate-900 text-sm truncate">{title}</h2>
          <span className="text-xs text-slate-500 shrink-0">v{version}</span>

          <div className="hidden sm:flex items-center gap-1 ml-3">
            {(
              [
                { key: "home", label: "홈" },
                { key: "review", label: "검토·서식" },
                { key: "file", label: "파일·결재" },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                onClick={() => setActiveTab(t.key)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-t-lg border-b-2 transition-colors cursor-pointer ${
                  activeTab === t.key
                    ? "border-indigo-600 text-indigo-700 bg-white"
                    : "border-transparent text-slate-600 hover:text-slate-900"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <button
          onClick={onClose}
          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 cursor-pointer mb-1"
          aria-label="문서 닫기"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* 리본 명령 그룹 */}
      <div className="px-4 py-2 bg-white flex flex-wrap items-center justify-between gap-3">
        {ribbonCommands}
        {statusIndicator}
      </div>

      {/* 엔진 정보 보조 표시 (접근성/상태) */}
      <div className="sr-only">{engineLabel}</div>
    </div>
  );
}

export function OfficeStatusBar({
  engineLabel,
  version,
  canEdit,
  storageLabel = "로컬 저장소",
  extraText,
}: {
  engineLabel: string;
  version: number;
  canEdit: boolean;
  storageLabel?: string;
  extraText?: string;
}) {
  return (
    <div className="px-3 py-1 bg-slate-100 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 shrink-0">
      <div className="flex items-center gap-3">
        <span className="font-semibold text-slate-700">{engineLabel}</span>
        <span>버전 v{version}</span>
        <span>{canEdit ? "편집 모드" : "읽기 전용"}</span>
      </div>
      <div className="flex items-center gap-3">
        {extraText && <span>{extraText}</span>}
        <span className="text-emerald-700 font-medium">{storageLabel}</span>
      </div>
    </div>
  );
}

function RibbonButton({
  icon,
  label,
  primary = false,
  danger = false,
  disabled = false,
  title,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  primary?: boolean;
  danger?: boolean;
  disabled?: boolean;
  title?: string;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled || !onClick}
      title={title}
      onClick={onClick}
      className={`px-2.5 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
        primary
          ? "bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-40"
          : danger
          ? "border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 disabled:opacity-40"
          : "border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-40"
      } ${disabled || !onClick ? "cursor-not-allowed" : "cursor-pointer"}`}
    >
      {icon}
      {label}
    </button>
  );
}
