import { useEffect, useState } from "react";
import { BarChart3, Download, FileSpreadsheet, Presentation } from "lucide-react";
import { workspaceApi } from "../api/client";

interface ChurchDataWorkspaceProps {
  churchName: string;
}

export function ChurchDataWorkspace({ churchName }: ChurchDataWorkspaceProps) {
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [onlyApproved, setOnlyApproved] = useState(true);
  const [message, setMessage] = useState("");
  const [data, setData] = useState<{
    only_approved: boolean;
    summary: { submission_count: number; total_participants: number; total_amount_krw: number };
    by_department: Array<{ department: string; count: number; participants: number; amount_krw: number }>;
    by_month: Array<{ month: string; count: number; participants: number; amount_krw: number }>;
    items: Array<{
      id: number;
      title: string;
      template_name: string;
      department: string;
      status: string;
      status_label: string;
      event_date: string | null;
      participant_count: number;
      amount_krw: number;
    }>;
  } | null>(null);

  const loadAnalytics = async () => {
    const res = await workspaceApi.getChurchAnalytics({ year, onlyApproved });
    setData(res);
  };

  useEffect(() => {
    void loadAnalytics();
  }, [year, onlyApproved]);

  const handleExportXlsx = async () => {
    if (!data) return;
    setMessage("ExcelJS로 연간 사역보고 XLSX 생성 중...");
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    const wsSummary = wb.addWorksheet("부서별 통계");
    wsSummary.addRow(["부서", "행사/보고 건수", "총 참여 인원(명)", "총 지출액(원)"]);
    for (const d of data.by_department) {
      wsSummary.addRow([d.department, d.count, d.participants, d.amount_krw]);
    }

    const wsItems = wb.addWorksheet("상세 목록");
    wsItems.addRow(["ID", "제목", "템플릿", "부서", "상태", "일자", "참여인원", "지출액(원)"]);
    for (const item of data.items) {
      wsItems.addRow([
        item.id,
        item.title,
        item.template_name,
        item.department,
        item.status_label,
        item.event_date || "",
        item.participant_count,
        item.amount_krw,
      ]);
    }

    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${churchName}_${year}_연간사역보고.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage("연간 사역보고 XLSX가 다운로드되었습니다.");
  };

  const handleExportPptx = async () => {
    if (!data) return;
    setMessage("PptxGenJS로 연간 사역보고 PPTX 생성 중...");
    const PptxGenJS = (await import("pptxgenjs")).default;
    const pptx = new PptxGenJS();
    pptx.layout = "LAYOUT_WIDE";

    const s1 = pptx.addSlide();
    s1.background = { color: "1E1B4B" };
    s1.addText(`${churchName} ${year} 연간 사역보고서`, {
      x: 0.8,
      y: 2.0,
      w: 11.5,
      h: 1.2,
      fontSize: 38,
      bold: true,
      color: "FFFFFF",
    });
    s1.addText(
      `총 보고 건수: ${data.summary.submission_count}건  |  총 참여 인원: ${data.summary.total_participants.toLocaleString("ko-KR")}명  |  총 지출액: ${data.summary.total_amount_krw.toLocaleString("ko-KR")}원`,
      { x: 0.8, y: 3.5, w: 11.5, h: 0.8, fontSize: 18, color: "C7D2FE" }
    );

    const s2 = pptx.addSlide();
    s2.addText("부서별 사역 집계", { x: 0.8, y: 0.5, w: 10, h: 0.7, fontSize: 28, bold: true, color: "0F172A" });
    const deptLines = data.by_department.map(
      (d) =>
        `• ${d.department}: ${d.count}건 / ${d.participants.toLocaleString("ko-KR")}명 / ${d.amount_krw.toLocaleString("ko-KR")}원`
    );
    s2.addText(deptLines.join("\n") || "집계된 데이터가 없습니다.", {
      x: 0.9,
      y: 1.5,
      w: 11,
      h: 4.8,
      fontSize: 18,
      color: "334155",
    });

    await pptx.writeFile({ fileName: `${churchName}_${year}_연간사역보고.pptx` });
    setMessage("연간 사역보고 PPTX가 다운로드되었습니다.");
  };

  return (
    <div className="space-y-6">
      <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-indigo-600" />
              Hanabok Data — 사역 통계 및 연간 보고서 자동 생성
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              공식 통계 정책: 기본값은 최종 승인(APPROVED)된 데이터만 집계합니다.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="number"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm"
            />
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyApproved}
                onChange={(e) => setOnlyApproved(e.target.checked)}
              />
              승인 데이터만 집계
            </label>
            <button
              onClick={() => void handleExportXlsx()}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              XLSX 보고서
            </button>
            <button
              onClick={() => void handleExportPptx()}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Presentation className="w-3.5 h-3.5" />
              PPTX 보고서
            </button>
            <a
              href={`/api/v1/data/export.csv?year=${encodeURIComponent(year)}&only_approved=${onlyApproved}`}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold inline-flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </a>
          </div>
        </div>

        {message && (
          <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 text-sm">
            {message}
          </div>
        )}

        {data && (
          <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">집계 보고 건수</div>
                <div className="text-2xl font-bold text-slate-900 mt-1">
                  {data.summary.submission_count}건
                </div>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">총 참여 인원</div>
                <div className="text-2xl font-bold text-indigo-700 mt-1">
                  {data.summary.total_participants.toLocaleString("ko-KR")}명
                </div>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">총 지출액</div>
                <div className="text-2xl font-bold text-emerald-700 mt-1">
                  {data.summary.total_amount_krw.toLocaleString("ko-KR")}원
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-2">
              <div className="rounded-xl border border-slate-200 p-4">
                <h2 className="font-bold text-sm text-slate-800 mb-3">부서별 현황</h2>
                {data.by_department.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">집계 데이터가 없습니다.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 text-sm">
                    {data.by_department.map((d) => (
                      <li key={d.department} className="py-2 flex items-center justify-between">
                        <span className="font-medium">{d.department}</span>
                        <span className="text-xs text-slate-600">
                          {d.count}건 · {d.participants.toLocaleString("ko-KR")}명 ·{" "}
                          {d.amount_krw.toLocaleString("ko-KR")}원
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 p-4">
                <h2 className="font-bold text-sm text-slate-800 mb-3">월별 추이</h2>
                {data.by_month.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">월별 데이터가 없습니다.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 text-sm">
                    {data.by_month.map((m) => (
                      <li key={m.month} className="py-2 flex items-center justify-between">
                        <span className="font-medium">{m.month}</span>
                        <span className="text-xs text-slate-600">
                          {m.count}건 · {m.participants.toLocaleString("ko-KR")}명 ·{" "}
                          {m.amount_krw.toLocaleString("ko-KR")}원
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
