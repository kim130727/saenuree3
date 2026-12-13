import { useEffect, useState } from "react";
import { Download, ExternalLink, Loader2, Plus, Save, Trash2, X } from "lucide-react";
import { workspaceApi } from "../api/client";
import type { OfficeDocumentItem } from "../types/workspace";

interface PptxEditorPanelProps {
  document: OfficeDocumentItem;
  canEdit: boolean;
  onUpdated: (updated: OfficeDocumentItem) => void;
  onSwitchOnlyOffice?: () => void;
  onClose: () => void;
}

interface SlideDraft {
  title: string;
  body: string;
}

/**
 * Phase 5: 브라우저 네이티브 PPTX 슬라이드 편집기 (지연 로딩).
 * - 열기: JSZip (MIT)으로 OOXML ppt/slides/slide*.xml 텍스트 파싱
 * - 저장: PptxGenJS (MIT)으로 유효한 PPTX 바이너리 생성 및 ETag 충돌 감지 저장
 * - 선택적 확장: ONLYOFFICE_SERVER_URL 설정 시 ONLYOFFICE 고급 편집기 전환 버튼 표시
 */
export default function PptxEditorPanel({
  document: doc,
  canEdit,
  onUpdated,
  onSwitchOnlyOffice,
  onClose,
}: PptxEditorPanelProps) {
  const [slides, setSlides] = useState<SlideDraft[]>([
    { title: doc.title, body: "슬라이드 본문을 입력하세요." },
  ]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [onlyOfficeReady, setOnlyOfficeReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const loadPptx = async () => {
      setLoading(true);
      setMessage("");
      try {
        void workspaceApi
          .getOnlyOfficeConfig(doc.id)
          .then((cfg) => {
            if (!cancelled) setOnlyOfficeReady(Boolean(cfg.configured));
          })
          .catch(() => {});

        const { buffer } = await workspaceApi.getDocumentBytes(doc.id);
        if (buffer.byteLength === 0) {
          if (!cancelled) {
            setSlides([{ title: doc.title, body: "여기에 프레젠테이션 내용을 입력하세요." }]);
            setMessage("새 PPTX 프레젠테이션이 준비되었습니다.");
            setLoading(false);
          }
          return;
        }

        const JSZip = (await import("jszip")).default;
        const zip = await JSZip.loadAsync(buffer);
        const slidePaths = Object.keys(zip.files)
          .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
          .sort((a, b) => {
            const na = Number(a.match(/slide(\d+)\.xml$/)?.[1] || 0);
            const nb = Number(b.match(/slide(\d+)\.xml$/)?.[1] || 0);
            return na - nb;
          });

        const parsed: SlideDraft[] = [];
        const parser = new DOMParser();
        for (const path of slidePaths) {
          const xmlText = await zip.files[path].async("string");
          const xmlDoc = parser.parseFromString(xmlText, "application/xml");
          const nodes = Array.from(xmlDoc.getElementsByTagName("a:t"));
          const texts = nodes.map((n) => (n.textContent || "").trim()).filter(Boolean);
          parsed.push({
            title: texts[0] || `슬라이드 ${parsed.length + 1}`,
            body: texts.slice(1).join("\n"),
          });
        }

        if (!cancelled) {
          setSlides(parsed.length > 0 ? parsed : [{ title: doc.title, body: "" }]);
          setActiveIdx(0);
          setMessage(`PPTX 슬라이드 ${parsed.length}장 로드 완료 (v${doc.version})`);
        }
      } catch (err) {
        if (!cancelled) {
          setMessage(err instanceof Error ? err.message : "PPTX 파일을 불러오지 못했습니다.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void loadPptx();
    return () => {
      cancelled = true;
    };
  }, [doc.id, doc.title, doc.version]);

  const handleSave = async () => {
    setSaving(true);
    setMessage("PPTX 생성 및 저장 중...");
    try {
      const PptxGenJS = (await import("pptxgenjs")).default;
      const pptx = new PptxGenJS();
      pptx.layout = "LAYOUT_WIDE";

      slides.forEach((s, idx) => {
        const slide = pptx.addSlide();
        if (idx === 0) {
          slide.background = { color: "1E293B" };
          slide.addText(s.title, {
            x: 0.8,
            y: 2.0,
            w: 11.5,
            h: 1.2,
            fontSize: 40,
            bold: true,
            color: "FFFFFF",
          });
          slide.addText(s.body, {
            x: 0.8,
            y: 3.4,
            w: 11.5,
            h: 2.6,
            fontSize: 20,
            color: "CBD5E1",
          });
        } else {
          slide.addText(s.title, {
            x: 0.8,
            y: 0.5,
            w: 11.5,
            h: 0.8,
            fontSize: 28,
            bold: true,
            color: "0F172A",
          });
          slide.addText(s.body, {
            x: 0.9,
            y: 1.5,
            w: 11.2,
            h: 5.0,
            fontSize: 20,
            color: "334155",
            valign: "top",
          });
        }
      });

      const out = (await pptx.write({ outputType: "uint8array" })) as Uint8Array;
      const res = await workspaceApi.saveDocumentBytes(doc.id, out, {
        expectedEtag: doc.remote_etag,
        note: "PPTX 슬라이드 편집 저장",
      });
      onUpdated(res.document);
      setMessage(`저장 완료 (v${res.document.version}, ${slides.length}슬라이드)`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "PPTX 저장에 실패했습니다.");
    } finally {
      setSaving(false);
    }
  };

  const current = slides[activeIdx] || slides[0];

  return (
    <section className="bg-white rounded-2xl border-2 border-amber-200 overflow-hidden shadow-sm">
      <div className="px-4 py-3 bg-amber-50/70 border-b border-amber-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-amber-600 text-white text-xs font-bold">PPTX</span>
            <h2 className="font-bold text-slate-900">{doc.title}</h2>
            <span className="text-xs text-slate-500">
              v{doc.version} · {slides.length}쪽
            </span>
          </div>
          {message && <p className="text-xs text-amber-900 mt-0.5">{message}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onlyOfficeReady && onSwitchOnlyOffice && (
            <button
              onClick={onSwitchOnlyOffice}
              className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              ONLYOFFICE로 열기
            </button>
          )}
          {canEdit && (
            <>
              <button
                onClick={() => {
                  const next = [...slides, { title: `슬라이드 ${slides.length + 1}`, body: "" }];
                  setSlides(next);
                  setActiveIdx(next.length - 1);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                슬라이드 추가
              </button>
              <button
                onClick={() => void handleSave()}
                disabled={saving || loading}
                className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? "저장 중..." : "저장"}
              </button>
            </>
          )}
          <a
            href={`/api/v1/documents/${doc.id}/download/`}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium inline-flex items-center gap-1"
          >
            <Download className="w-3.5 h-3.5" />
            다운로드
          </a>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="p-10 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          PPTX 슬라이드를 불러오는 중...
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-4 min-h-[420px]">
          <div className="border-r border-slate-200 bg-slate-50 p-3 space-y-2 max-h-[520px] overflow-y-auto">
            {slides.map((s, idx) => (
              <div
                key={idx}
                onClick={() => setActiveIdx(idx)}
                className={`p-2.5 rounded-lg border cursor-pointer text-xs flex items-center justify-between gap-2 ${
                  idx === activeIdx
                    ? "bg-amber-50 border-amber-400 font-semibold text-amber-900"
                    : "bg-white border-slate-200 text-slate-700 hover:border-amber-300"
                }`}
              >
                <span className="truncate">
                  {idx + 1}. {s.title}
                </span>
                {canEdit && slides.length > 1 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      const next = slides.filter((_, i) => i !== idx);
                      setSlides(next);
                      setActiveIdx(Math.max(0, idx - 1));
                    }}
                    className="text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="md:col-span-3 p-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                슬라이드 {activeIdx + 1} 제목
              </label>
              <input
                value={current.title}
                readOnly={!canEdit}
                onChange={(e) => {
                  const val = e.target.value;
                  setSlides((prev) =>
                    prev.map((s, i) => (i === activeIdx ? { ...s, title: val } : s))
                  );
                }}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 font-bold text-base focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">슬라이드 본문</label>
              <textarea
                rows={10}
                value={current.body}
                readOnly={!canEdit}
                onChange={(e) => {
                  const val = e.target.value;
                  setSlides((prev) =>
                    prev.map((s, i) => (i === activeIdx ? { ...s, body: val } : s))
                  );
                }}
                className="w-full p-3.5 rounded-lg border border-slate-300 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
