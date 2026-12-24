import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Download, Plus, Upload, Wallet } from "lucide-react";
type ApiRequest = <T>(path: string, init?: RequestInit) => Promise<T>;

interface BudgetVersionItem {
  id: number;
  fiscal_year: number;
  version_no: number;
  title: string;
  status: string;
  status_label: string;
  approved_at: string | null;
}

interface BudgetLineItem {
  id: number;
  item_code: string;
  item_name: string;
  direction: "INCOME" | "EXPENSE";
  category_name: string;
  department_name: string;
  amount: number | null;
  approved_amount: number;
  reserved_amount: number;
  executed_amount: number;
  available_amount: number;
  basis_note: string;
}

interface BudgetsResponse {
  permissions: {
    can_manage_budget: boolean;
    can_approve_budget: boolean;
    can_create_expense: boolean;
    can_confirm_payment: boolean;
  };
  fiscal_years: Array<{ id: number; year: number; status: string }>;
  versions: BudgetVersionItem[];
  selected_version_id: number | null;
  lines: BudgetLineItem[];
}

interface ExpenseItem {
  id: number;
  fiscal_year: number;
  title: string;
  total_amount: number;
  paid_amount: number;
  remaining_amount: number;
  status: string;
  status_label: string;
  approval_document_id: number | null;
  approval_status: string | null;
}

function getCsrfToken(): string {
  const match = document.cookie.match(/(^| )csrftoken=([^;]+)/);
  return match ? decodeURIComponent(match[2]) : "";
}

function fmtWon(val: number | null | undefined): string {
  if (val === null || val === undefined) return "미편성";
  return `${val.toLocaleString("ko-KR")}원`;
}

export default function ErpWorkspace({ apiRequest }: { apiRequest: ApiRequest }) {
  const [budgets, setBudgets] = useState<BudgetsResponse | null>(null);
  const [expenses, setExpenses] = useState<ExpenseItem[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // 지출 신청 초안 폼
  const [expTitle, setExpTitle] = useState("");
  const [expLineId, setExpLineId] = useState<string>("");
  const [expAmount, setExpAmount] = useState("");
  const [expMemo, setExpMemo] = useState("");

  // 확장 탭 상태 (ERP-04/05/06)
  const [subTab, setSubTab] = useState<"budget" | "recurring" | "donations" | "accounting">("budget");
  const [schedules, setSchedules] = useState<
    Array<{ id: number; title: string; vendor_name: string; cycle_label: string; expected_amount: number; start_date: string; end_date: string | null }>
  >([]);
  const [funds, setFunds] = useState<
    Array<{ id: number; code: string; name: string; opening_balance: number; inflow: number; outflow: number; ending_balance: number }>
  >([]);
  const [donations, setDonations] = useState<
    Array<{ id: number; donated_date: string; donor_display: string; total_amount: number; note: string }>
  >([]);
  const [journalEntries, setJournalEntries] = useState<
    Array<{ id: number; entry_no: string; entry_date: string; description: string; status_label: string; total_debit: number }>
  >([]);
  const [bankTxs, setBankTxs] = useState<
    Array<{ id: number; external_key: string; tx_date: string; amount: number; counterparty: string; status_label: string }>
  >([]);

  const loadAll = useCallback(async (verId?: number | null) => {
    setLoading(true);
    setError("");
    try {
      const q = verId ? `?version_id=${verId}` : "";
      const [bRes, eRes] = await Promise.all([
        apiRequest<BudgetsResponse>(`/api/v1/erp/budgets/${q}`),
        apiRequest<{ expenses: ExpenseItem[] }>("/api/v1/erp/expenses/"),
      ]);
      setBudgets(bRes);
      setSelectedVersionId(bRes.selected_version_id);
      setExpenses(eRes.expenses);
    } catch (e) {
      setError(e instanceof Error ? e.message : "재정/예산 정보를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (subTab === "recurring") {
      void apiRequest<{ schedules: typeof schedules }>("/api/v1/erp/recurring/")
        .then((r) => setSchedules(r.schedules))
        .catch((e) => setError(e instanceof Error ? e.message : "정기지출 조회 실패"));
    } else if (subTab === "donations") {
      void Promise.all([
        apiRequest<{ funds: typeof funds }>("/api/v1/erp/funds/"),
        apiRequest<{ donations: typeof donations }>("/api/v1/erp/donations/"),
      ])
        .then(([f, d]) => {
          setFunds(f.funds);
          setDonations(d.donations);
        })
        .catch((e) => setError(e instanceof Error ? e.message : "헌금/기금 조회 실패"));
    } else if (subTab === "accounting") {
      void Promise.all([
        apiRequest<{ entries: typeof journalEntries }>("/api/v1/erp/journal-entries/"),
        apiRequest<{ transactions: typeof bankTxs }>("/api/v1/erp/bank-reconciliations/"),
      ])
        .then(([j, b]) => {
          setJournalEntries(j.entries);
          setBankTxs(b.transactions);
        })
        .catch((e) => setError(e instanceof Error ? e.message : "회계/은행 대사 권한이 없거나 조회 실패"));
    }
  }, [subTab]);

  const currentVersion = budgets?.versions.find((v) => v.id === selectedVersionId) || null;
  const expenseLines = (budgets?.lines || []).filter((l) => l.direction === "EXPENSE");

  const totals = (budgets?.lines || []).reduce(
    (acc, l) => {
      if (l.direction === "INCOME") acc.income += l.approved_amount;
      else {
        acc.expense += l.approved_amount;
        acc.reserved += l.reserved_amount;
        acc.executed += l.executed_amount;
        acc.available += l.available_amount;
      }
      return acc;
    },
    { income: 0, expense: 0, reserved: 0, executed: 0, available: 0 },
  );

  async function handleBudgetUpload(file: File) {
    setError("");
    setNotice("");
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("year", String(currentVersion?.fiscal_year || 2027));
      const res = await fetch("/api/v1/erp/budget-imports/", {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRFToken": getCsrfToken() },
        body: form,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.detail || "예산 파일 업로드 실패");
      const s = json.batch.summary;
      setNotice(
        `예산 파일 스테이징 완료 (${json.batch.filename}): 수입 ${fmtWon(s.recalculated_income)}, 지출 ${fmtWon(s.recalculated_expense)}, 수식오류 ${s.formula_error_count}건`,
      );
      await loadAll(selectedVersionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "예산 업로드 오류");
    }
  }

  async function handleApproveVersion() {
    if (!currentVersion) return;
    setError("");
    setNotice("");
    try {
      await apiRequest(`/api/v1/erp/budget-versions/${currentVersion.id}/approve/`, { method: "POST" });
      setNotice(`${currentVersion.title} 예산이 확정(집행중)되었습니다.`);
      await loadAll(currentVersion.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "예산 확정에 실패했습니다.");
    }
  }

  async function handleCreateExpense(e: React.FormEvent) {
    e.preventDefault();
    if (!currentVersion || !expLineId) return;
    setError("");
    setNotice("");
    try {
      await apiRequest("/api/v1/erp/expenses/", {
        method: "POST",
        body: JSON.stringify({
          budget_version_id: currentVersion.id,
          title: expTitle,
          lines: [
            {
              budget_line_id: Number(expLineId),
              amount: Number(expAmount),
              memo: expMemo,
            },
          ],
        }),
      });
      setExpTitle("");
      setExpAmount("");
      setExpMemo("");
      setNotice("지출 신청 초안이 생성되었습니다.");
      await loadAll(currentVersion.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "지출 신청 작성에 실패했습니다.");
    }
  }

  async function handleSubmitExpense(expenseId: number) {
    setError("");
    setNotice("");
    try {
      await apiRequest(`/api/v1/erp/expenses/${expenseId}/submit/`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setNotice(`지출 신청 #${expenseId}이 전자결재에 상신되고 예산이 예약되었습니다.`);
      await loadAll(selectedVersionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "지출 상신에 실패했습니다.");
    }
  }

  async function handleConfirmPayment(expense: ExpenseItem) {
    setError("");
    setNotice("");
    try {
      await apiRequest(`/api/v1/erp/expenses/${expense.id}/payments/`, {
        method: "POST",
        body: JSON.stringify({
          amount: expense.remaining_amount,
          reference_no: `PAY-${expense.id}-${Date.now()}`,
        }),
      });
      setNotice(`지출 #${expense.id} 잔액 ${fmtWon(expense.remaining_amount)} 지급이 확정되었습니다.`);
      await loadAll(selectedVersionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "지급 확인에 실패했습니다.");
    }
  }

  return (
    <div className="space-y-6">
      <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Wallet className="w-5 h-5 text-indigo-600" />
            <div>
              <h1 className="text-xl font-bold">재정 · 예산 · 지출결의 (Hanabok ERP)</h1>
              <p className="text-xs text-slate-500">
                예산 편성·예약·집행 통제 및 기존 전자결재 연동 (초안/확정 버전 엄격 분리)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {budgets && budgets.versions.length > 0 && (
              <select
                value={selectedVersionId ?? ""}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setSelectedVersionId(id);
                  void loadAll(id);
                }}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              >
                {budgets.versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.fiscal_year}년 {v.title} ({v.status_label})
                  </option>
                ))}
              </select>
            )}

            {currentVersion && (
              <span
                className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                  currentVersion.status === "ACTIVE" || currentVersion.status === "APPROVED"
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-amber-50 text-amber-700"
                }`}
              >
                {currentVersion.status_label}
              </span>
            )}

            {budgets?.permissions.can_approve_budget &&
              currentVersion &&
              (currentVersion.status === "DRAFT" || currentVersion.status === "REVIEW") && (
                <button
                  type="button"
                  onClick={handleApproveVersion}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
                >
                  <CheckCircle2 className="w-4 h-4" /> 예산 확정
                </button>
              )}

            {budgets?.permissions.can_manage_budget && (
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
                <Upload className="w-4 h-4" /> 예산 파일 업로드
                <input
                  type="file"
                  accept=".xlsx,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleBudgetUpload(f);
                    e.currentTarget.value = "";
                  }}
                />
              </label>
            )}

            <a
              href={`/api/v1/erp/reports/budget-execution/?format=csv${currentVersion ? `&year=${currentVersion.fiscal_year}` : ""}`}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="w-4 h-4" /> 집행 CSV
            </a>
          </div>
        </div>

        {error && <div className="p-3 rounded-xl bg-rose-50 text-rose-700 text-sm">{error}</div>}
        {notice && <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 text-sm">{notice}</div>}

        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          {(
            [
              ["budget", "예산 · 지출결의"],
              ["recurring", "정기지출 (ERP-04)"],
              ["donations", "헌금 · 지정기금 (ERP-05)"],
              ["accounting", "복식부기 · 은행대사 (ERP-06)"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setError("");
                setSubTab(key);
              }}
              className={`px-3 py-1.5 rounded-xl text-sm font-medium ${
                subTab === key
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {subTab === "recurring" && (
          <div className="space-y-2">
            {schedules.length === 0 ? (
              <p className="text-sm text-slate-400 py-6 text-center">등록된 정기지출 계약이 없습니다.</p>
            ) : (
              schedules.map((s) => (
                <div key={s.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between text-sm">
                  <div>
                    <div className="font-semibold text-slate-900">
                      {s.title} ({s.cycle_label})
                    </div>
                    <div className="text-xs text-slate-500">
                      {s.vendor_name || "수취처 미지정"} · {s.start_date} ~ {s.end_date || "무기한"}
                    </div>
                  </div>
                  <div className="font-bold text-slate-900">{fmtWon(s.expected_amount)}</div>
                </div>
              ))
            )}
          </div>
        )}

        {subTab === "donations" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <h3 className="font-semibold text-sm text-slate-700">지정기금 원장</h3>
              {funds.length === 0 ? (
                <p className="text-sm text-slate-400 py-4">등록된 기금이 없습니다.</p>
              ) : (
                funds.map((f) => (
                  <div key={f.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-sm">
                    <div className="font-semibold">{f.name}</div>
                    <div className="text-xs text-slate-600">
                      기초 {fmtWon(f.opening_balance)} + 유입 {fmtWon(f.inflow)} − 지출 {fmtWon(f.outflow)} ={" "}
                      <strong>{fmtWon(f.ending_balance)}</strong>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="space-y-2">
              <h3 className="font-semibold text-sm text-slate-700">최근 헌금 내역</h3>
              {donations.length === 0 ? (
                <p className="text-sm text-slate-400 py-4">조회 가능한 헌금 내역이 없습니다.</p>
              ) : (
                donations.map((d) => (
                  <div key={d.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between text-sm">
                    <div>
                      <span className="font-medium">{d.donor_display}</span>{" "}
                      <span className="text-xs text-slate-500">({d.donated_date})</span>
                    </div>
                    <span className="font-semibold text-indigo-700">{fmtWon(d.total_amount)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {subTab === "accounting" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <h3 className="font-semibold text-sm text-slate-700">복식부기 전표</h3>
              {journalEntries.length === 0 ? (
                <p className="text-sm text-slate-400 py-4">등록된 회계 전표가 없습니다.</p>
              ) : (
                journalEntries.map((j) => (
                  <div key={j.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between text-sm">
                    <div>
                      <div className="font-semibold">
                        {j.entry_no} · {j.description}
                      </div>
                      <div className="text-xs text-slate-500">
                        {j.entry_date} · {j.status_label}
                      </div>
                    </div>
                    <span className="font-semibold">{fmtWon(j.total_debit)}</span>
                  </div>
                ))
              )}
            </div>
            <div className="space-y-2">
              <h3 className="font-semibold text-sm text-slate-700">은행 거래 대사</h3>
              {bankTxs.length === 0 ? (
                <p className="text-sm text-slate-400 py-4">등록된 은행 거래가 없습니다.</p>
              ) : (
                bankTxs.map((t) => (
                  <div key={t.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between text-sm">
                    <div>
                      <div className="font-medium">{t.counterparty || t.external_key}</div>
                      <div className="text-xs text-slate-500">
                        {t.tx_date} · {t.status_label}
                      </div>
                    </div>
                    <span className="font-semibold">{fmtWon(t.amount)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {subTab === "budget" && (
          <>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {[
            ["수입 편성", fmtWon(totals.income)],
            ["지출 편성", fmtWon(totals.expense)],
            ["결재 예약액", fmtWon(totals.reserved)],
            ["집행 확정액", fmtWon(totals.executed)],
            ["가용 예산", fmtWon(totals.available)],
          ].map(([label, value]) => (
            <div key={label} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-xs text-slate-500">{label}</div>
              <div className="text-base font-bold text-slate-900">{value}</div>
            </div>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-left text-slate-500">
                <th className="py-2 pr-3">구분</th>
                <th className="py-2 pr-3">분류</th>
                <th className="py-2 pr-3">항목명</th>
                <th className="py-2 pr-3 text-right">편성액</th>
                <th className="py-2 pr-3 text-right">예약액</th>
                <th className="py-2 pr-3 text-right">집행액</th>
                <th className="py-2 text-right">가용액</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-400">
                    불러오는 중...
                  </td>
                </tr>
              ) : !budgets || budgets.lines.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-400">
                    등록된 예산 항목이 없습니다.
                  </td>
                </tr>
              ) : (
                budgets.lines.map((line) => (
                  <tr key={line.id} className="border-b border-slate-100">
                    <td className="py-2 pr-3">
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-medium ${
                          line.direction === "INCOME"
                            ? "bg-sky-50 text-sky-700"
                            : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {line.direction === "INCOME" ? "수입" : "지출"}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-slate-600">{line.category_name}</td>
                    <td className="py-2 pr-3 font-medium text-slate-900">{line.item_name}</td>
                    <td className="py-2 pr-3 text-right">{fmtWon(line.amount)}</td>
                    <td className="py-2 pr-3 text-right text-amber-700">{fmtWon(line.reserved_amount)}</td>
                    <td className="py-2 pr-3 text-right text-indigo-700">{fmtWon(line.executed_amount)}</td>
                    <td className="py-2 text-right font-semibold text-emerald-700">
                      {fmtWon(line.available_amount)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
          </>
        )}
      </section>

      <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
        <h2 className="text-lg font-bold">지출결의 · 전자결재 연동 · 지급 확인</h2>

        {budgets?.permissions.can_create_expense &&
          currentVersion &&
          (currentVersion.status === "ACTIVE" || currentVersion.status === "APPROVED") && (
            <form onSubmit={handleCreateExpense} className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-5 gap-3">
              <input
                required
                value={expTitle}
                onChange={(e) => setExpTitle(e.target.value)}
                placeholder="지출 건명 *"
                className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
              />
              <select
                required
                value={expLineId}
                onChange={(e) => setExpLineId(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
              >
                <option value="">예산 항목 선택 *</option>
                {expenseLines.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.category_name} / {l.item_name} (가용 {fmtWon(l.available_amount)})
                  </option>
                ))}
              </select>
              <input
                required
                type="number"
                min={1}
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                placeholder="신청 금액(원) *"
                className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
              />
              <input
                value={expMemo}
                onChange={(e) => setExpMemo(e.target.value)}
                placeholder="세부 내역"
                className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
              >
                <Plus className="w-4 h-4" /> 지출 초안 작성
              </button>
            </form>
          )}

        <div className="space-y-2">
          {expenses.length === 0 ? (
            <p className="text-sm text-slate-400 py-4 text-center">등록된 지출 신청이 없습니다.</p>
          ) : (
            expenses.map((exp) => (
              <div
                key={exp.id}
                className="p-4 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-sm"
              >
                <div>
                  <div className="font-semibold text-slate-900">
                    #{exp.id} {exp.title}{" "}
                    <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-slate-100 text-slate-700">
                      {exp.status_label}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    신청액 {fmtWon(exp.total_amount)} · 지급액 {fmtWon(exp.paid_amount)} · 잔액{" "}
                    {fmtWon(exp.remaining_amount)}
                    {exp.approval_document_id && (
                      <>
                        {" "}
                        ·{" "}
                        <a
                          href={`/approvals/doc/${exp.approval_document_id}/`}
                          className="text-indigo-600 hover:underline"
                        >
                          결재문서 #{exp.approval_document_id} ({exp.approval_status})
                        </a>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {exp.status === "DRAFT" && (
                    <button
                      type="button"
                      onClick={() => void handleSubmitExpense(exp.id)}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700"
                    >
                      결재 상신 및 예산 예약
                    </button>
                  )}
                  {budgets?.permissions.can_confirm_payment &&
                    (exp.status === "APPROVED" || exp.status === "PARTIALLY_PAID") &&
                    exp.remaining_amount > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleConfirmPayment(exp)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                      >
                        잔액 지급 확인 ({fmtWon(exp.remaining_amount)})
                      </button>
                    )}
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
