import { useEffect, useState } from "react";
import { Download, Loader2, Plus, Save, X } from "lucide-react";
import { workspaceApi } from "../api/client";
import type { OfficeDocumentItem } from "../types/workspace";

interface SpreadsheetPanelProps {
  document: OfficeDocumentItem;
  canEdit: boolean;
  onUpdated: (updated: OfficeDocumentItem) => void;
  onClose: () => void;
}

/**
 * Phase 5: ExcelJS (MIT) 기반 지연 로딩 XLSX 스프레드시트 편집기.
 * 초기 번들에 포함되지 않으며 XLSX 문서를 열 때만 동적 로드된다.
 */
export default function SpreadsheetPanel({
  document: doc,
  canEdit,
  onUpdated,
  onClose,
}: SpreadsheetPanelProps) {
  const [sheetName, setSheetName] = useState("Sheet1");
  const [rows, setRows] = useState<string[][]>([
    ["항목", "부서", "예산(원)", "지출(원)", "비고"],
    ["", "", "0", "0", ""],
  ]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    const loadXlsx = async () => {
      setLoading(true);
      setMessage("");
      try {
        const { buffer } = await workspaceApi.getDocumentBytes(doc.id);
        if (buffer.byteLength === 0) {
          if (!cancelled) {
            setMessage("새 엑셀 시트가 준비되었습니다.");
            setLoading(false);
          }
          return;
        }
        const ExcelJS = (await import("exceljs")).default;
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(buffer);
        const ws = workbook.worksheets[0];
        if (ws && !cancelled) {
          setSheetName(ws.name || "Sheet1");
          const parsed: string[][] = [];
          const colCount = Math.max(5, ws.columnCount || 5);
          ws.eachRow({ includeEmpty: true }, (row) => {
            const cells: string[] = [];
            for (let c = 1; c <= colCount; c += 1) {
              const val = row.getCell(c).value;
              cells.push(val == null ? "" : String(val));
            }
            parsed.push(cells);
          });
          if (parsed.length > 0) setRows(parsed);
        }
      } catch (err) {
        if (!cancelled) {
          setMessage(err instanceof Error ? err.message : "XLSX 로드 실패");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void loadXlsx();
    return () => {
      cancelled = true;
    };
  }, [doc.id]);

  const handleSave = async () => {
    setSaving(true);
    setMessage("XLSX 저장 중...");
    try {
      const ExcelJS = (await import("exceljs")).default;
      const workbook = new ExcelJS.Workbook();
      const ws = workbook.addWorksheet(sheetName || "Sheet1");
      for (const r of rows) {
        ws.addRow(
          r.map((cell) => {
            const trimmed = cell.trim();
            if (trimmed !== "" && /^-?\d+(\.\d+)?$/.test(trimmed)) {
              return Number(trimmed);
            }
            return cell;
          })
        );
      }
      const outBuffer = await workbook.xlsx.writeBuffer();
      const res = await workspaceApi.saveDocumentBytes(doc.id, new Uint8Array(outBuffer), {
        expectedEtag: doc.remote_etag,
        note: "ExcelJS 스프레드시트 저장",
      });
      onUpdated(res.document);
      setMessage(`저장 완료 (v${res.document.version})`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "XLSX 저장 실패");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="bg-white rounded-2xl border-2 border-emerald-200 overflow-hidden shadow-sm">
      <div className="px-4 py-3 bg-emerald-50/60 border-b border-emerald-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-xs font-bold">
              XLSX
            </span>
            <h2 className="font-bold text-slate-900">{doc.title}</h2>
            <span className="text-xs text-slate-500">v{doc.version}</span>
          </div>
          {message && <p className="text-xs text-emerald-800 mt-0.5">{message}</p>}
        </div>
        <div className="flex items-center gap-2">
          {canEdit && (
            <>
              <button
                onClick={() =>
                  setRows((prev) => [...prev, new Array(prev[0]?.length || 5).fill("")])
                }
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />행 추가
              </button>
              <button
                onClick={() => void handleSave()}
                disabled={saving || loading}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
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
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="p-10 text-center text-sm text-slate-500 inline-flex items-center gap-2 w-full justify-center">
          <Loader2 className="w-4 h-4 animate-spin" />
          스프레드시트 불러오는 중...
        </div>
      ) : (
        <div className="p-4 overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <tbody>
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className={rIdx === 0 ? "bg-slate-100 font-semibold" : ""}>
                  <td className="border border-slate-200 px-2 py-1 text-xs text-slate-400 text-center w-10">
                    {rIdx + 1}
                  </td>
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="border border-slate-200 p-0">
                      <input
                        value={cell}
                        readOnly={!canEdit}
                        onChange={(e) => {
                          const val = e.target.value;
                          setRows((prev) =>
                            prev.map((r, ri) =>
                              ri === rIdx ? r.map((c, ci) => (ci === cIdx ? val : c)) : r
                            )
                          );
                        }}
                        className="w-full px-2.5 py-1.5 bg-transparent focus:bg-emerald-50/40 focus:outline-none text-sm"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
