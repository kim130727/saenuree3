import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Building2,
  FileText,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Users,
  Wallet,
} from "lucide-react";
import type { ChurchSettings } from "./firestore";
import {
  isPermissionDeniedError,
  type BudgetSummary,
  type DepartmentSummary,
  type DocumentSummary,
  type ExpenseSummary,
  type HomeView,
  type HostWorkspacePorts,
  type MemberSummary,
  type UserProfileSummary,
} from "./ports";

export type WorkspaceSection = "office" | "erp" | "members";

interface Props {
  section: WorkspaceSection;
  uid: string;
  userEmail: string | null;
  church: ChurchSettings | null;
  profile: UserProfileSummary | null;
  ports: HostWorkspacePorts;
  onSelectSection: (section: WorkspaceSection) => void;
  onLogout: () => void;
}

type SectionDataState<T> =
  | { status: "loading" }
  | { status: "ready"; data: T }
  | { status: "denied" }
  | { status: "error"; message: string };

const VISIBILITY_LABEL: Record<DocumentSummary["visibility"], string> = {
  OFFICIAL: "공식 문서",
  DEPARTMENT: "부서 문서",
  PRIVATE: "개인 문서",
};

const NAV_ITEMS: Array<{
  key: WorkspaceSection;
  label: string;
  description: string;
  icon: typeof FileText;
}> = [
  { key: "office", label: "오피스 (문서)", description: "공식·내 문서·부서 문서 조회", icon: FileText },
  { key: "erp", label: "행정·재정", description: "지출 요청 및 예산 조회", icon: Wallet },
  { key: "members", label: "교적", description: "성도 명부 요약 조회", icon: Users },
];

function formatAmount(value?: number): string {
  if (typeof value !== "number" || Number.isNaN(value)) return "-";
  return value.toLocaleString("ko-KR") + "원";
}

function formatTimestamp(value: unknown): string {
  if (!value) return "-";
  if (typeof value === "string") return value.slice(0, 16).replace("T", " ");
  if (typeof value === "object" && value !== null && "toDate" in value && typeof (value as { toDate: unknown }).toDate === "function") {
    return (value as { toDate: () => Date }).toDate().toLocaleDateString("ko-KR");
  }
  return "-";
}

export default function WorkspaceReadOnlyView({
  section,
  uid,
  userEmail,
  church,
  profile,
  ports,
  onSelectSection,
  onLogout,
}: Props) {
  const [reloadKey, setReloadKey] = useState(0);
  const [departments, setDepartments] = useState<DepartmentSummary[]>([]);
  const [selectedDeptId, setSelectedDeptId] = useState<string>("");
  const [homePref, setHomePref] = useState<HomeView>("home");
  const [prefMessage, setPrefMessage] = useState("");

  const [officeState, setOfficeState] = useState<
    SectionDataState<{ official: DocumentSummary[]; mine: DocumentSummary[]; department: DocumentSummary[] }>
  >({ status: "loading" });
  const [erpState, setErpState] = useState<
    SectionDataState<{
      myExpenses: ExpenseSummary[];
      allExpenses: ExpenseSummary[] | null;
      budgets: BudgetSummary[] | null;
      financeDenied: boolean;
    }>
  >({ status: "loading" });
  const [membersState, setMembersState] = useState<SectionDataState<MemberSummary[]>>({ status: "loading" });

  useEffect(() => {
    let active = true;
    void Promise.all([
      ports.departments.list().catch(() => [] as DepartmentSummary[]),
      ports.preferences.get(uid).catch(() => null),
    ]).then(([deptList, pref]) => {
      if (!active) return;
      setDepartments(deptList);
      if (pref?.home) setHomePref(pref.home);
      const defaultDept = profile?.departmentIds?.[0] ?? deptList[0]?.id ?? "";
      setSelectedDeptId((prev) => prev || defaultDept);
    });
    return () => {
      active = false;
    };
  }, [ports, uid, profile, reloadKey]);

  useEffect(() => {
    if (section !== "office") return;
    let active = true;
    setOfficeState({ status: "loading" });
    void (async () => {
      try {
        const [official, mine] = await Promise.all([
          ports.documents.listOfficial(),
          ports.documents.listMine(uid),
        ]);
        let department: DocumentSummary[] = [];
        if (selectedDeptId) {
          try {
            department = await ports.documents.listDepartment(selectedDeptId);
          } catch (err) {
            if (!isPermissionDeniedError(err)) throw err;
          }
        }
        if (active) setOfficeState({ status: "ready", data: { official, mine, department } });
      } catch (err) {
        if (!active) return;
        if (isPermissionDeniedError(err)) {
          setOfficeState({ status: "denied" });
        } else {
          setOfficeState({
            status: "error",
            message: err instanceof Error ? err.message : "문서 목록을 불러오지 못했습니다.",
          });
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [section, ports, uid, selectedDeptId, reloadKey]);

  useEffect(() => {
    if (section !== "erp") return;
    let active = true;
    setErpState({ status: "loading" });
    void (async () => {
      try {
        const myExpenses = await ports.approvals.listMyExpenses(uid);
        let allExpenses: ExpenseSummary[] | null = null;
        let budgets: BudgetSummary[] | null = null;
        let financeDenied = false;
        try {
          [allExpenses, budgets] = await Promise.all([
            ports.approvals.listAllExpenses(),
            ports.budgets.list(),
          ]);
        } catch (err) {
          if (isPermissionDeniedError(err)) {
            financeDenied = true;
          } else {
            throw err;
          }
        }
        if (active) {
          setErpState({
            status: "ready",
            data: { myExpenses, allExpenses, budgets, financeDenied },
          });
        }
      } catch (err) {
        if (!active) return;
        if (isPermissionDeniedError(err)) {
          setErpState({ status: "denied" });
        } else {
          setErpState({
            status: "error",
            message: err instanceof Error ? err.message : "행정·재정 정보를 불러오지 못했습니다.",
          });
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [section, ports, uid, reloadKey]);

  useEffect(() => {
    if (section !== "members") return;
    let active = true;
    setMembersState({ status: "loading" });
    void (async () => {
      try {
        const list = await ports.members.list();
        if (active) setMembersState({ status: "ready", data: list });
      } catch (err) {
        if (!active) return;
        if (isPermissionDeniedError(err)) {
          setMembersState({ status: "denied" });
        } else {
          setMembersState({
            status: "error",
            message: err instanceof Error ? err.message : "교적 목록을 불러오지 못했습니다.",
          });
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [section, ports, reloadKey]);

  async function handleSaveHomePref(nextHome: HomeView) {
    setHomePref(nextHome);
    setPrefMessage("저장 중…");
    try {
      await ports.preferences.saveHome(uid, nextHome);
      setPrefMessage("기본 화면 설정을 저장했습니다.");
    } catch {
      setPrefMessage("설정을 저장하지 못했습니다.");
    }
  }

  return (
    <div className="workspace min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <a
              href="#home"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" />
              교회 홈
            </a>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold text-slate-900">
                  {church?.name ?? "새누리3교회"} 업무 공간
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-900">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  승인 계정
                </span>
              </div>
              <p className="text-xs text-slate-500">
                {profile?.displayName ? `${profile.displayName} (${userEmail ?? uid})` : userEmail ?? uid}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-sm">
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              새로고침
            </button>
            <a
              href="#updates"
              className="hidden sm:inline-flex items-center rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              업데이트 현황
            </a>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-800 px-3 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              로그아웃
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-6 lg:grid-cols-[240px_1fr]">
        <aside className="space-y-4">
          <nav aria-label="업무 공간 메뉴" className="rounded-2xl border border-slate-200 bg-white p-2">
            <ul className="space-y-1">
              {NAV_ITEMS.map(({ key, label, description, icon: Icon }) => {
                const current = section === key;
                return (
                  <li key={key}>
                    <button
                      type="button"
                      aria-current={current ? "page" : undefined}
                      onClick={() => onSelectSection(key)}
                      className={`flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                        current
                          ? "bg-emerald-50 text-emerald-950"
                          : "text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${current ? "text-emerald-800" : "text-slate-500"}`} />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold">{label}</span>
                        <span className="block text-xs text-slate-500">{description}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Building2 className="h-3.5 w-3.5 text-emerald-800" />
              기본 시작 화면 설정
            </div>
            <select
              aria-label="기본 시작 화면"
              value={homePref}
              onChange={(e) => void handleSaveHomePref(e.target.value as HomeView)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
            >
              <option value="home">교회 홈</option>
              <option value="office">오피스 (문서)</option>
              <option value="erp">행정·재정</option>
              <option value="members">교적</option>
            </select>
            {prefMessage && <p className="text-xs text-emerald-800">{prefMessage}</p>}
          </section>
        </aside>

        <main className="space-y-5">
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950"
          >
            <span className="inline-flex items-center gap-2 font-medium">
              <Lock className="h-4 w-4 shrink-0 text-amber-700" />
              읽기·조회 모드입니다. 문서 저장, 전자결재 상신·승인, 지급 확정은 신뢰된 서버 연결 후 활성화됩니다.
            </span>
          </div>

          {section === "office" && (
            <section className="space-y-5">
              {officeState.status === "loading" && (
                <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                  문서 목록을 불러오는 중입니다…
                </div>
              )}
              {officeState.status === "denied" && (
                <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-700">
                  문서 열람 권한이 없습니다. 관리자에게 권한 설정을 확인해 주세요.
                </div>
              )}
              {officeState.status === "error" && (
                <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                  {officeState.message}
                </div>
              )}
              {officeState.status === "ready" && (
                <>
                  <DocumentTableCard
                    title="공식 문서"
                    emptyText="등록된 공식 문서가 없습니다."
                    items={officeState.data.official}
                  />
                  <DocumentTableCard
                    title="내 문서"
                    emptyText="작성한 개인 문서가 없습니다."
                    items={officeState.data.mine}
                  />
                  <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-base font-bold text-slate-900">부서 문서</h2>
                      {departments.length > 0 && (
                        <select
                          aria-label="부서 선택"
                          value={selectedDeptId}
                          onChange={(e) => setSelectedDeptId(e.target.value)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        >
                          {departments.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name ?? d.id}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    {officeState.data.department.length === 0 ? (
                      <p className="text-sm text-slate-500">
                        조회 가능한 부서 문서가 없거나 소속 부서가 지정되지 않았습니다.
                      </p>
                    ) : (
                      <DocumentList items={officeState.data.department} />
                    )}
                  </section>
                </>
              )}
            </section>
          )}

          {section === "erp" && (
            <section className="space-y-5">
              {erpState.status === "loading" && (
                <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                  행정·재정 정보를 불러오는 중입니다…
                </div>
              )}
              {erpState.status === "denied" && (
                <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-700">
                  행정·재정 열람 권한이 없습니다.
                </div>
              )}
              {erpState.status === "error" && (
                <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                  {erpState.message}
                </div>
              )}
              {erpState.status === "ready" && (
                <>
                  <ExpenseTableCard
                    title="내 지출 요청"
                    emptyText="등록된 지출 요청이 없습니다."
                    items={erpState.data.myExpenses}
                  />
                  {erpState.data.financeDenied ? (
                    <section className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
                      전체 지출 내역과 예산 조회는 재정 담당자(`FINANCE`) 또는 관리자(`CHURCH_ADMIN`) 권한이 필요합니다.
                    </section>
                  ) : (
                    <>
                      <ExpenseTableCard
                        title="전체 지출 내역"
                        emptyText="등록된 전체 지출 내역이 없습니다."
                        items={erpState.data.allExpenses ?? []}
                      />
                      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                        <h2 className="text-base font-bold text-slate-900">예산 현황</h2>
                        {(erpState.data.budgets ?? []).length === 0 ? (
                          <p className="text-sm text-slate-500">등록된 예산 항목이 없습니다.</p>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full border-collapse text-left text-sm">
                              <thead>
                                <tr className="border-b border-slate-200 text-xs text-slate-500">
                                  <th className="py-2 pr-4">회계연도</th>
                                  <th className="py-2 pr-4">예산명</th>
                                  <th className="py-2 pr-4">배정액</th>
                                  <th className="py-2">집행액</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {(erpState.data.budgets ?? []).map((b) => (
                                  <tr key={b.id}>
                                    <td className="py-2.5 pr-4 font-mono text-xs">{b.fiscalYear ?? "-"}</td>
                                    <td className="py-2.5 pr-4 font-medium">{b.name ?? b.id}</td>
                                    <td className="py-2.5 pr-4">{formatAmount(b.allocatedAmount)}</td>
                                    <td className="py-2.5">{formatAmount(b.usedAmount)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </section>
                    </>
                  )}
                </>
              )}
            </section>
          )}

          {section === "members" && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
              <h2 className="text-base font-bold text-slate-900">교적 명부 요약</h2>
              {membersState.status === "loading" && (
                <p className="py-6 text-center text-sm text-slate-500">교적 정보를 불러오는 중입니다…</p>
              )}
              {membersState.status === "denied" && (
                <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
                  교적 열람은 목회자(`PASTOR`, `MINISTER`) 또는 관리자(`CHURCH_ADMIN`) 권한이 필요합니다.
                </p>
              )}
              {membersState.status === "error" && (
                <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">
                  {membersState.message}
                </p>
              )}
              {membersState.status === "ready" && (
                membersState.data.length === 0 ? (
                  <p className="text-sm text-slate-500">등록된 성도 요약 정보가 없습니다.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs text-slate-500">
                          <th className="py-2 pr-4">이름</th>
                          <th className="py-2 pr-4">직분</th>
                          <th className="py-2 pr-4">소속 부서</th>
                          <th className="py-2">상태</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {membersState.data.map((m) => (
                          <tr key={m.id}>
                            <td className="py-2.5 pr-4 font-semibold">{m.name ?? m.id}</td>
                            <td className="py-2.5 pr-4 text-slate-600">{m.position ?? "-"}</td>
                            <td className="py-2.5 pr-4 text-slate-600">{m.departmentName ?? "-"}</td>
                            <td className="py-2.5 text-slate-600">{m.status ?? "-"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              )}
            </section>
          )}
        </main>
      </div>
    </div>
  );
}

function DocumentList({ items }: { items: DocumentSummary[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-xs text-slate-500">
            <th className="py-2 pr-4">제목</th>
            <th className="py-2 pr-4">구분</th>
            <th className="py-2 pr-4">버전</th>
            <th className="py-2">수정일</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {items.map((doc) => (
            <tr key={doc.id}>
              <td className="py-2.5 pr-4 font-medium text-slate-900">{doc.title || doc.id}</td>
              <td className="py-2.5 pr-4 text-xs text-slate-600">
                {VISIBILITY_LABEL[doc.visibility] ?? doc.visibility}
              </td>
              <td className="py-2.5 pr-4 font-mono text-xs text-slate-600">
                {doc.version ? `v${doc.version}` : "-"}
              </td>
              <td className="py-2.5 text-xs text-slate-500">{formatTimestamp(doc.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DocumentTableCard({
  title,
  emptyText,
  items,
}: {
  title: string;
  emptyText: string;
  items: DocumentSummary[];
}) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
      <h2 className="text-base font-bold text-slate-900">{title}</h2>
      {items.length === 0 ? (
        <p className="text-sm text-slate-500">{emptyText}</p>
      ) : (
        <DocumentList items={items} />
      )}
    </section>
  );
}

function ExpenseTableCard({
  title,
  emptyText,
  items,
}: {
  title: string;
  emptyText: string;
  items: ExpenseSummary[];
}) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
      <h2 className="text-base font-bold text-slate-900">{title}</h2>
      {items.length === 0 ? (
        <p className="text-sm text-slate-500">{emptyText}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th className="py-2 pr-4">문서 ID</th>
                <th className="py-2 pr-4">금액</th>
                <th className="py-2 pr-4">상태</th>
                <th className="py-2">수정일</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((e) => (
                <tr key={e.id}>
                  <td className="py-2.5 pr-4 font-mono text-xs">{e.id}</td>
                  <td className="py-2.5 pr-4 font-medium">{formatAmount(e.amount)}</td>
                  <td className="py-2.5 pr-4 text-xs text-slate-600">{e.status ?? "-"}</td>
                  <td className="py-2.5 text-xs text-slate-500">{formatTimestamp(e.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
