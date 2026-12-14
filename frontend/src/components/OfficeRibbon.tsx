import { useEffect, useReducer, useState } from "react";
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
import { officeCommands, type CommandGroup, type RibbonAction } from "../adapters/office/ribbonCommands";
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
  onDownload?: () => void;
  onCopy?: () => void;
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

type RibbonTab = "home" | "file" | "review" | CommandGroup;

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
  onDownload,
  onCopy,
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

  const [query, setQuery] = useState("");
  const [failure, setFailure] = useState("");
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => commandAdapter?.subscribe(refresh), [commandAdapter]);

  const engine = commandAdapter?.getCapabilities().engine;
  const groups = engine && engine !== "rhwp" ? officeCommands[engine] : null;
  const tabs: { key: RibbonTab; label: string }[] = [
    { key: "home", label: "홈" },
    ...(Object.keys(groups ?? {}) as CommandGroup[]).map(key => ({ key, label: key })),
    ...(onVerify || onPrint ? [{ key: "review" as const, label: "검토·서식" }] : []),
    { key: "file", label: "파일·결재" },
  ];
  const busy = loading || saving;
  const canUndo = canEdit && !busy && commandAdapter?.canExecute("undo");
  const canRedo = canEdit && !busy && commandAdapter?.canExecute("redo");
  const canSave = Boolean(canEdit && onSave && !busy);
  const term = groups ? query.trim().toLowerCase() : "";
  const actions: RibbonAction[] = groups ? term
    ? (Object.values(groups).flat() as RibbonAction[]).filter(([label, id]) =>
        label.includes(term) || id.toLowerCase().includes(term))
    : activeTab in groups ? groups[activeTab as CommandGroup] : [] : [];
  const run = async (label: string, id: string, args: unknown = null) => {
    setFailure("");
    if (!await commandAdapter?.execute(id, args)) setFailure(label + " 명령을 실행할 수 없습니다.");
  };
  const selectTab = (tab: RibbonTab) => {
    setQuery("");
    setFailure("");
    setActiveTab(tab);
  };

  const ribbonCommands = (
    <div className="flex flex-wrap items-center gap-1.5">
      {(term || (groups && activeTab in groups)) && (
        <div className="flex items-center gap-1 overflow-x-auto max-w-[90vw] py-1">
          {actions.map(([label, id, args, viewOnly]) => {
            const state = commandAdapter?.getCommandState(id, args);
            return (
              <button key={label} type="button"
                disabled={busy || !state?.enabled || (!canEdit && !viewOnly)}
                aria-pressed={state?.active}
                onMouseDown={event => event.preventDefault()}
                onClick={() => void run(label, id, args)}
                className="shrink-0 text-xs font-medium rounded-md px-2.5 py-1.5 text-slate-700 hover:bg-slate-100 aria-pressed:bg-indigo-100 aria-pressed:text-indigo-800 disabled:opacity-40 disabled:cursor-not-allowed">
                {label}
              </button>
            );
          })}
          {!actions.length && <span className="text-xs text-slate-500">일치하는 명령이 없습니다.</span>}
        </div>
      )}
      {!term && activeTab === "home" && (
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
            onClick={() => void run("실행 취소", "undo")}
          />
          <RibbonButton
            icon={<Redo2 className="w-3.5 h-3.5" />}
            label="다시 실행"
            disabled={!canRedo}
            title={canRedo ? "다시 실행 (Redo)" : "현재 엔진에서 Command Redo 미지원"}
            onClick={() => void run("다시 실행", "redo")}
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

      {!term && activeTab === "review" && (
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
          {!groups && onSwitchOnlyOffice && (
            <RibbonButton
              icon={<ExternalLink className="w-3.5 h-3.5" />}
              label="ONLYOFFICE 전환"
              onClick={onSwitchOnlyOffice}
            />
          )}
        </>
      )}

      {!term && activeTab === "file" && (
        <>
          {groups && onSwitchOnlyOffice && (
            <RibbonButton icon={<ExternalLink size={14} />} label="ONLYOFFICE 전환" onClick={onSwitchOnlyOffice} />
          )}
          {onCreateNew && (
            <RibbonButton
              icon={<FilePlus2 className="w-3.5 h-3.5" />}
              label="새 파일"
              onClick={onCreateNew}
            />
          )}
          <RibbonButton
            icon={<Save className="w-3.5 h-3.5" />}
            label="저장"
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
          {onCopy && canEdit && (
            <RibbonButton icon={<Download size={14} />} label="현재 편집본 다운로드" disabled={busy} onClick={onCopy} />
          )}
          {onDownload && (
            <RibbonButton icon={<Download size={14} />} label="원본 다운로드" disabled={saving} onClick={onDownload} />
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

  const search = groups && (
    <input type="search" aria-label="편집 명령 검색" placeholder="명령 검색" value={query}
      onChange={event => { setQuery(event.target.value); setFailure(""); }}
      onKeyDown={event => { if (event.key === "Escape") setQuery(""); }}
      className="w-28 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs focus:border-indigo-500" />
  );

  const statusIndicator = failure && statusTone !== "error" ? <span role="alert" className="text-xs text-rose-700">{failure}</span> : (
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

          <div className="inline-flex flex-wrap items-center rounded-md bg-slate-100 p-0.5">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                onMouseDown={event => event.preventDefault()}
                onClick={() => selectTab(t.key)}
                className={`px-2.5 py-0.5 text-xs font-semibold rounded transition-colors cursor-pointer ${
                  !term && activeTab === t.key
                    ? "bg-white text-indigo-700 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="w-px h-5 bg-slate-200 hidden sm:block" />
          {search}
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

          <div className="flex flex-wrap items-center gap-1 ml-3">
            {tabs.map((t) => (
              <button
                key={t.key}
                onMouseDown={event => event.preventDefault()}
                onClick={() => selectTab(t.key)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-t-lg border-b-2 transition-colors cursor-pointer ${
                  !term && activeTab === t.key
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
        {search}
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
      onMouseDown={event => event.preventDefault()}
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
