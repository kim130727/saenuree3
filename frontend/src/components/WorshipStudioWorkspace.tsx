import { useEffect, useState, type FormEvent } from "react";
import { BookOpen, Music, Plus, Presentation } from "lucide-react";
import { workspaceApi } from "../api/client";

interface WorshipStudioProps {
  mode: "sermons" | "worship";
  churchName: string;
}

export function WorshipStudioWorkspace({ mode, churchName }: WorshipStudioProps) {
  const [sermons, setSermons] = useState<
    Array<{
      id: number;
      sermon_date: string;
      service_type: string;
      title: string;
      preacher: string;
      scripture: string;
      series: string;
      key_message: string;
      small_group_questions: string;
    }>
  >([]);
  const [services, setServices] = useState<
    Array<{
      id: number;
      service_date: string;
      service_name: string;
      theme: string;
      sermon: { id: number; title: string; preacher: string; scripture: string; key_message: string } | null;
      order_items: Array<{ order: number; category: string; title: string; assignee: string }>;
      hymns: Array<{ title: string; hymn_number?: string }>;
      bulletin_notes: string;
    }>
  >([]);
  const [message, setMessage] = useState("");

  // 설교 등록 폼
  const [sermonDate, setSermonDate] = useState(new Date().toISOString().slice(0, 10));
  const [sermonTitle, setSermonTitle] = useState("");
  const [preacher, setPreacher] = useState("");
  const [scripture, setScripture] = useState("");
  const [series, setSeries] = useState("");
  const [keyMessage, setKeyMessage] = useState("");

  // 예배 순서 등록 폼
  const [serviceDate, setServiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [serviceName, setServiceName] = useState("주일예배");
  const [theme, setTheme] = useState("");
  const [selectedSermonId, setSelectedSermonId] = useState("");
  const [hymnText, setHymnText] = useState("");
  const [bulletinNotes, setBulletinNotes] = useState("");

  const loadAll = async () => {
    const [sRes, wRes] = await Promise.all([
      workspaceApi.listSermons(),
      workspaceApi.listWorshipServices(),
    ]);
    setSermons(sRes.sermons);
    setServices(wRes.services);
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleCreateSermon = async (e: FormEvent) => {
    e.preventDefault();
    await workspaceApi.createSermon({
      sermon_date: sermonDate,
      service_type: "주일예배",
      title: sermonTitle,
      preacher,
      scripture,
      series,
      key_message: keyMessage,
    });
    setSermonTitle("");
    setScripture("");
    setKeyMessage("");
    setMessage("설교가 아카이브에 등록되었습니다.");
    await loadAll();
  };

  const handleCreateService = async (e: FormEvent) => {
    e.preventDefault();
    const hymns = hymnText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((title) => ({ title }));
    await workspaceApi.createWorshipService({
      service_date: serviceDate,
      service_name: serviceName,
      theme,
      sermon_id: selectedSermonId ? Number(selectedSermonId) : null,
      hymns,
      bulletin_notes: bulletinNotes,
    });
    setTheme("");
    setHymnText("");
    setBulletinNotes("");
    setMessage("예배 준비 자료가 저장되었습니다.");
    await loadAll();
  };

  const handleGenerateWorshipPptx = async (service: (typeof services)[number]) => {
    setMessage("PptxGenJS로 예배 PPTX 생성 중...");
    const PptxGenJS = (await import("pptxgenjs")).default;
    const pptx = new PptxGenJS();
    pptx.layout = "LAYOUT_WIDE";

    // 표지 슬라이드
    const cover = pptx.addSlide();
    cover.background = { color: "1E293B" };
    cover.addText(churchName, { x: 0.8, y: 1.4, w: 11.5, h: 0.6, fontSize: 22, color: "CBD5E1" });
    cover.addText(`${service.service_name}`, {
      x: 0.8,
      y: 2.2,
      w: 11.5,
      h: 1.2,
      fontSize: 44,
      bold: true,
      color: "FFFFFF",
    });
    cover.addText(`${service.service_date}${service.theme ? ` · ${service.theme}` : ""}`, {
      x: 0.8,
      y: 3.6,
      w: 11.5,
      h: 0.6,
      fontSize: 20,
      color: "93C5FD",
    });

    // 예배 순서 슬라이드
    const orderSlide = pptx.addSlide();
    orderSlide.addText("예배 순서", { x: 0.8, y: 0.5, w: 10, h: 0.7, fontSize: 28, bold: true, color: "0F172A" });
    const orderLines = service.order_items.map(
      (item) => `${item.order}. [${item.category}] ${item.title} (${item.assignee})`
    );
    orderSlide.addText(orderLines.join("\n"), {
      x: 0.9,
      y: 1.4,
      w: 11,
      h: 5.2,
      fontSize: 20,
      color: "334155",
      valign: "top",
    });

    // 설교 슬라이드
    if (service.sermon) {
      const sermonSlide = pptx.addSlide();
      sermonSlide.background = { color: "0F172A" };
      sermonSlide.addText(service.sermon.scripture, {
        x: 0.8,
        y: 1.4,
        w: 11.5,
        h: 0.7,
        fontSize: 24,
        color: "93C5FD",
      });
      sermonSlide.addText(service.sermon.title, {
        x: 0.8,
        y: 2.3,
        w: 11.5,
        h: 1.3,
        fontSize: 40,
        bold: true,
        color: "FFFFFF",
      });
      sermonSlide.addText(
        `설교: ${service.sermon.preacher}${service.sermon.key_message ? `\n\n${service.sermon.key_message}` : ""}`,
        { x: 0.8, y: 3.9, w: 11.5, h: 2.2, fontSize: 20, color: "E2E8F0" }
      );
    }

    // 찬양 슬라이드
    if (service.hymns.length > 0) {
      const hymnSlide = pptx.addSlide();
      hymnSlide.addText("찬양 목록", { x: 0.8, y: 0.5, w: 10, h: 0.7, fontSize: 28, bold: true, color: "0F172A" });
      hymnSlide.addText(
        service.hymns.map((h, i) => `${i + 1}. ${h.title}`).join("\n"),
        { x: 0.9, y: 1.5, w: 11, h: 4.5, fontSize: 22, color: "334155" }
      );
    }

    await pptx.writeFile({ fileName: `${service.service_date}_${service.service_name}.pptx` });
    setMessage("예배 PPTX 파일이 생성되어 다운로드되었습니다.");
  };

  return (
    <div className="space-y-6">
      <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            {mode === "sermons" ? (
              <BookOpen className="w-5 h-5 text-indigo-600" />
            ) : (
              <Music className="w-5 h-5 text-indigo-600" />
            )}
            Worship Studio — {mode === "sermons" ? "설교 관리 및 아카이브" : "예배 준비 및 PPTX 생성"}
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            예배 준비 자료 작성·검토·PPTX 자동 생성을 지원합니다. (실시간 예배 화면 송출 및 방송 장비 제어는 보류 범위)
          </p>
        </div>

        {message && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">
            {message}
          </div>
        )}

        {mode === "sermons" ? (
          <form onSubmit={handleCreateSermon} className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
            <input
              type="date"
              required
              value={sermonDate}
              onChange={(e) => setSermonDate(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <input
              required
              value={sermonTitle}
              onChange={(e) => setSermonTitle(e.target.value)}
              placeholder="설교 제목 *"
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <input
              required
              value={preacher}
              onChange={(e) => setPreacher(e.target.value)}
              placeholder="설교자 *"
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <input
              required
              value={scripture}
              onChange={(e) => setScripture(e.target.value)}
              placeholder="성경 본문 * (예: 요한복음 3:16)"
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <input
              value={series}
              onChange={(e) => setSeries(e.target.value)}
              placeholder="설교 시리즈 (선택)"
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              설교 등록
            </button>
            <textarea
              rows={2}
              value={keyMessage}
              onChange={(e) => setKeyMessage(e.target.value)}
              placeholder="핵심 메시지 (선택)"
              className="md:col-span-3 px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </form>
        ) : (
          <form onSubmit={handleCreateService} className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
            <input
              type="date"
              required
              value={serviceDate}
              onChange={(e) => setServiceDate(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <input
              required
              value={serviceName}
              onChange={(e) => setServiceName(e.target.value)}
              placeholder="예배명 (예: 주일 2부 예배)"
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <select
              value={selectedSermonId}
              onChange={(e) => setSelectedSermonId(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            >
              <option value="">연결할 설교 선택 (선택)</option>
              {sermons.map((s) => (
                <option key={s.id} value={s.id}>
                  [{s.sermon_date}] {s.title}
                </option>
              ))}
            </select>
            <input
              value={theme}
              onChange={(e) => setTheme(e.target.value)}
              placeholder="예배 주제 (선택)"
              className="md:col-span-2 px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              예배 준비 등록
            </button>
            <textarea
              rows={2}
              value={hymnText}
              onChange={(e) => setHymnText(e.target.value)}
              placeholder="찬양 목록 (줄바꿈으로 구분, 저작권/출처 확인 필요)"
              className="md:col-span-2 px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <textarea
              rows={2}
              value={bulletinNotes}
              onChange={(e) => setBulletinNotes(e.target.value)}
              placeholder="주보 광고/안내"
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </form>
        )}
      </section>

      {mode === "sermons" ? (
        <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
          <h2 className="font-bold text-lg">설교 아카이브 ({sermons.length})</h2>
          {sermons.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">등록된 설교가 없습니다.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {sermons.map((s) => (
                <li key={s.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900">
                      [{s.sermon_date}] {s.title}
                    </div>
                    <div className="text-xs text-slate-500">
                      {s.preacher} · {s.scripture} {s.series ? `· ${s.series}` : ""}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
          <h2 className="font-bold text-lg">예배 준비 목록 ({services.length})</h2>
          {services.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">등록된 예배 준비 자료가 없습니다.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {services.map((w) => (
                <li key={w.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-slate-900">
                      [{w.service_date}] {w.service_name} {w.theme ? `— ${w.theme}` : ""}
                    </div>
                    <div className="text-xs text-slate-500">
                      {w.sermon ? `설교: ${w.sermon.title} (${w.sermon.scripture})` : "설교 미연결"} · 찬양{" "}
                      {w.hymns.length}곡
                    </div>
                  </div>
                  <button
                    onClick={() => void handleGenerateWorshipPptx(w)}
                    className="px-3.5 py-2 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Presentation className="w-4 h-4" />
                    예배 PPTX 생성
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
