import { useMemo, useRef, useState } from "react";
import DOMPurify from "dompurify";
import {
  Bold,
  Code2,
  Columns2,
  Eye,
  Heading2,
  Italic,
  List,
  Monitor,
  Newspaper,
  Pencil,
  Save,
  Send,
  Smartphone,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import { OfficeStatusBar } from "./OfficeRibbon";
import type { OfficeDocumentItem } from "../types/workspace";

interface HtmlMarkdownEditorPanelProps {
  document: OfficeDocumentItem;
  content: string;
  canEdit: boolean;
  fullScreen?: boolean;
  saveMessage: string;
  onChange: (nextContent: string) => void;
  onSave: () => Promise<void>;
  onSubmitApproval?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
  onClose: () => void;
}

type ViewMode = "split" | "visual" | "source";
type PreviewViewport = "desktop" | "mobile";

/**
 * 경량 안전 Markdown -> HTML 변환기 (외부 무거운 의존성 없이 표·제목·목록·인용·링크·강조 지원, DOMPurify로 최종 정제)
 */
function renderMarkdownToSafeHtml(md: string): string {
  const escapeHtml = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const inlineFormat = (line: string) =>
    escapeHtml(line)
      .replace(/`([^`]+)`/g, '<code class="px-1 py-0.5 rounded bg-slate-100 text-indigo-700 text-xs">$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>")
      .replace(
        /\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g,
        '<a href="$2" target="_blank" rel="noopener noreferrer" class="text-indigo-600 underline">$1</a>'
      );

  const lines = md.split(/\r?\n/);
  const out: string[] = [];
  let inList = false;

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      if (inList) {
        out.push("</ul>");
        inList = false;
      }
      continue;
    }
    if (line.startsWith("### ")) {
      if (inList) {
        out.push("</ul>");
        inList = false;
      }
      out.push(`<h3 class="text-base font-bold text-slate-900 mt-4 mb-1.5">${inlineFormat(line.slice(4))}</h3>`);
    } else if (line.startsWith("## ")) {
      if (inList) {
        out.push("</ul>");
        inList = false;
      }
      out.push(`<h2 class="text-lg font-bold text-slate-900 mt-5 mb-2 border-b border-slate-200 pb-1">${inlineFormat(line.slice(3))}</h2>`);
    } else if (line.startsWith("# ")) {
      if (inList) {
        out.push("</ul>");
        inList = false;
      }
      out.push(`<h1 class="text-2xl font-bold text-slate-900 mb-3">${inlineFormat(line.slice(2))}</h1>`);
    } else if (line.startsWith("> ")) {
      if (inList) {
        out.push("</ul>");
        inList = false;
      }
      out.push(
        `<blockquote class="border-l-4 border-indigo-400 bg-indigo-50/50 px-3 py-2 my-2 text-sm text-slate-700">${inlineFormat(
          line.slice(2)
        )}</blockquote>`
      );
    } else if (line.startsWith("- ") || line.startsWith("* ")) {
      if (!inList) {
        out.push('<ul class="list-disc pl-5 space-y-1 my-2 text-sm text-slate-700">');
        inList = true;
      }
      out.push(`<li>${inlineFormat(line.slice(2))}</li>`);
    } else if (line === "---") {
      if (inList) {
        out.push("</ul>");
        inList = false;
      }
      out.push('<hr class="my-4 border-slate-200" />');
    } else {
      if (inList) {
        out.push("</ul>");
        inList = false;
      }
      out.push(`<p class="text-sm text-slate-700 leading-relaxed my-1.5">${inlineFormat(line)}</p>`);
    }
  }
  if (inList) out.push("</ul>");

  return DOMPurify.sanitize(out.join("\n"));
}

const CHURCH_HTML_BULLETIN_SNIPPET = `<section style="background:#eef2ff;border-radius:12px;padding:16px;margin-bottom:16px;">
  <div style="font-size:12px;color:#4338ca;font-weight:700;">새누리3교회 주일예배 전자주보</div>
  <h1 style="font-size:22px;font-weight:800;margin:6px 0;color:#0f172a;">은혜 위에 은혜 (요 1:16)</h1>
  <p style="font-size:13px;color:#475569;margin:0;">설교: 담임목사 · 본문: 요한복음 1:14-18</p>
</section>
<h2 style="font-size:16px;font-weight:700;margin:16px 0 8px;">예배 순서</h2>
<table style="width:100%;border-collapse:collapse;font-size:13px;">
  <tr><th style="text-align:left;padding:8px;border:1px solid #e2e8f0;background:#f8fafc;">순서</th><th style="text-align:left;padding:8px;border:1px solid #e2e8f0;background:#f8fafc;">내용</th><th style="text-align:left;padding:8px;border:1px solid #e2e8f0;background:#f8fafc;">담당</th></tr>
  <tr><td style="padding:8px;border:1px solid #e2e8f0;">경배와 찬양</td><td style="padding:8px;border:1px solid #e2e8f0;">주 하나님 지으신 모든 세계</td><td style="padding:8px;border:1px solid #e2e8f0;">찬양팀</td></tr>
  <tr><td style="padding:8px;border:1px solid #e2e8f0;">대표기도</td><td style="padding:8px;border:1px solid #e2e8f0;">주일 대표기도</td><td style="padding:8px;border:1px solid #e2e8f0;">장로</td></tr>
  <tr><td style="padding:8px;border:1px solid #e2e8f0;">말씀 선포</td><td style="padding:8px;border:1px solid #e2e8f0;">은혜 위에 은혜</td><td style="padding:8px;border:1px solid #e2e8f0;">담임목사</td></tr>
</table>`;

const CHURCH_MD_NOTICE_SNIPPET = `## 주간 교회 소식

> 모든 성도님들을 주님의 이름으로 환영합니다.

- **새가족 환영 모임**: 주일 2부 예배 후 2층 새가족실
- **수요 기도회**: 매주 수요일 오후 7시 30분 본당
- **청년부 온라인 모임**: 금요일 오후 8시 (웨일온 링크는 내부 메뉴 확인)
`;

export function HtmlMarkdownEditorPanel({
  document: doc,
  content,
  canEdit,
  fullScreen = false,
  saveMessage,
  onChange,
  onSave,
  onSubmitApproval,
  onRename,
  onDelete,
  onClose,
}: HtmlMarkdownEditorPanelProps) {
  const isHtml = doc.doc_type === "HTML";
  const [viewMode, setViewMode] = useState<ViewMode>("split");
  const [viewport, setViewport] = useState<PreviewViewport>("desktop");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const sanitizedPreviewHtml = useMemo(() => {
    if (isHtml) {
      return DOMPurify.sanitize(content || "<p style='color:#94a3b8'>HTML 내용을 입력하세요.</p>");
    }
    return renderMarkdownToSafeHtml(content || "");
  }, [content, isHtml]);

  const insertSnippet = (before: string, after = "") => {
    if (!canEdit) return;
    const el = textareaRef.current;
    if (!el) {
      onChange(content + before + after);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = content.slice(start, end);
    const next = content.slice(0, start) + before + selected + after + content.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };

  return (
    <section
      className={
        fullScreen
          ? "bg-white flex flex-col flex-1 min-h-0 h-full w-full overflow-hidden"
          : "bg-white rounded-2xl border-2 border-indigo-200 overflow-hidden shadow-xs flex flex-col h-[calc(100vh-140px)] min-h-[600px]"
      }
    >
      {/* 상단 툴바 */}
      <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 text-xs font-bold">
            {doc.doc_type}
          </span>
          <h2 className="font-bold text-sm text-slate-900 truncate">{doc.title}</h2>
          <span className="text-xs text-slate-500 hidden sm:inline">
            DOMPurify XSS 정제 적용
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* 보기 모드 전환 */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("split")}
              className={`px-2 py-1 rounded inline-flex items-center gap-1 cursor-pointer ${
                viewMode === "split" ? "bg-indigo-600 text-white font-semibold" : "text-slate-600"
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              분할
            </button>
            <button
              type="button"
              onClick={() => setViewMode("visual")}
              className={`px-2 py-1 rounded inline-flex items-center gap-1 cursor-pointer ${
                viewMode === "visual" ? "bg-indigo-600 text-white font-semibold" : "text-slate-600"
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              미리보기
            </button>
            <button
              type="button"
              onClick={() => setViewMode("source")}
              className={`px-2 py-1 rounded inline-flex items-center gap-1 cursor-pointer ${
                viewMode === "source" ? "bg-indigo-600 text-white font-semibold" : "text-slate-600"
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              소스
            </button>
          </div>

          {/* 데스크톱/모바일 미리보기 폭 전환 */}
          {viewMode !== "source" && (
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewport("desktop")}
                className={`p-1 rounded cursor-pointer ${
                  viewport === "desktop" ? "bg-slate-800 text-white" : "text-slate-500"
                }`}
                title="데스크톱 폭 미리보기"
              >
                <Monitor className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewport("mobile")}
                className={`p-1 rounded cursor-pointer ${
                  viewport === "mobile" ? "bg-slate-800 text-white" : "text-slate-500"
                }`}
                title="모바일(390px) 전자주보/홈페이지 미리보기"
              >
                <Smartphone className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {onSubmitApproval && (
            <button
              type="button"
              onClick={onSubmitApproval}
              className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              결재 상신
            </button>
          )}

          {canEdit && onRename && (
            <button
              type="button"
              onClick={onRename}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
              title="문서 이름 변경"
            >
              <Pencil className="w-3.5 h-3.5" />
              이름 변경
            </button>
          )}

          {canEdit && (
            <button
              type="button"
              onClick={() => void onSave()}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              저장
            </button>
          )}

          {canEdit && onDelete && (
            <button
              type="button"
              onClick={onDelete}
              className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              title="문서 삭제"
            >
              <Trash2 className="w-3.5 h-3.5" />
              삭제
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 cursor-pointer"
            aria-label="편집기 닫기"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 서식 & 교회 템플릿 스니펫 리본 */}
      {canEdit && viewMode !== "visual" && (
        <div className="px-3 py-1.5 bg-white border-b border-slate-200 flex flex-wrap items-center gap-1.5 text-xs shrink-0">
          <button
            type="button"
            onClick={() => insertSnippet(isHtml ? "<h2>" : "## ", isHtml ? "</h2>\n" : "")}
            className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
          >
            <Heading2 className="w-3.5 h-3.5" />
            제목
          </button>
          <button
            type="button"
            onClick={() => insertSnippet(isHtml ? "<strong>" : "**", isHtml ? "</strong>" : "**")}
            className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
          >
            <Bold className="w-3.5 h-3.5" />
            굵게
          </button>
          <button
            type="button"
            onClick={() => insertSnippet(isHtml ? "<em>" : "*", isHtml ? "</em>" : "*")}
            className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
          >
            <Italic className="w-3.5 h-3.5" />
            기울임
          </button>
          <button
            type="button"
            onClick={() => insertSnippet(isHtml ? "<ul>\n  <li>항목</li>\n</ul>\n" : "- ")}
            className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
          >
            <List className="w-3.5 h-3.5" />
            목록
          </button>
          <button
            type="button"
            onClick={() =>
              insertSnippet(
                isHtml
                  ? '<table style="width:100%;border-collapse:collapse;">\n  <tr><th style="border:1px solid #cbd5e1;padding:6px;">항목</th><th style="border:1px solid #cbd5e1;padding:6px;">내용</th></tr>\n  <tr><td style="border:1px solid #cbd5e1;padding:6px;">예시</td><td style="border:1px solid #cbd5e1;padding:6px;">입력</td></tr>\n</table>\n'
                  : "| 항목 | 내용 |\n| --- | --- |\n| 예시 | 입력 |\n"
              )
            }
            className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
          >
            <Table2 className="w-3.5 h-3.5" />
            표 삽입
          </button>

          <span className="w-px h-4 bg-slate-200 mx-1" />

          <button
            type="button"
            onClick={() =>
              insertSnippet(
                isHtml ? `\n${CHURCH_HTML_BULLETIN_SNIPPET}\n` : `\n${CHURCH_MD_NOTICE_SNIPPET}\n`
              )
            }
            className="px-2.5 py-1 rounded bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Newspaper className="w-3.5 h-3.5" />
            {isHtml ? "전자주보 HTML 블록 삽입" : "교회 소식 템플릿 삽입"}
          </button>
        </div>
      )}

      {/* 본문 편집 + 실시간 미리보기 */}
      <div
        className={`flex-1 min-h-0 overflow-hidden grid ${
          viewMode === "split" ? "grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200" : "grid-cols-1"
        }`}
      >
        {viewMode !== "visual" && (
          <div className="p-3 bg-slate-950/2 flex flex-col min-h-0 h-full">
            <textarea
              ref={textareaRef}
              value={content}
              readOnly={!canEdit}
              onChange={(e) => onChange(e.target.value)}
              placeholder={
                isHtml
                  ? "전자주보 또는 교회 홈페이지 HTML을 작성하세요..."
                  : "Markdown(# 제목, **굵게**, - 목록)으로 작성하세요..."
              }
              className="w-full flex-1 min-h-0 p-3 rounded-xl border border-slate-300 bg-white font-mono text-xs leading-relaxed resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        )}

        {viewMode !== "source" && (
          <div className="p-4 bg-slate-50/70 overflow-auto min-h-0 h-full">
            <div
              className={`mx-auto bg-white rounded-xl border border-slate-200 p-5 shadow-2xs transition-all ${
                viewport === "mobile" ? "max-w-[390px]" : "w-full"
              }`}
              dangerouslySetInnerHTML={{ __html: sanitizedPreviewHtml }}
            />
          </div>
        )}
      </div>

      <OfficeStatusBar
        engineLabel={isHtml ? "HTML Visual Editor (DOMPurify)" : "Markdown Split Editor (DOMPurify)"}
        version={doc.version}
        canEdit={canEdit}
        storageLabel={saveMessage || "편집 준비 완료"}
        extraText={`${content.length.toLocaleString("ko-KR")}자 · ${
          viewport === "mobile" ? "모바일(390px)" : "데스크톱"
        }`}
      />
    </section>
  );
}

export default HtmlMarkdownEditorPanel;
