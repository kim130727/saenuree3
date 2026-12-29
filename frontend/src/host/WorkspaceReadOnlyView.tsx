import { Suspense, lazy, useEffect, useState } from "react";
import {
  ArrowLeft,
  Building2,
  FileText,
  Lock,
  LogOut,
  ShieldCheck,
  Users,
  Wallet,
} from "lucide-react";
import type { ChurchSettings } from "./firestore";
import type { HomeView, HostWorkspacePorts, UserProfileSummary } from "./ports";

const HostOfficePanel = lazy(() => import("./HostOfficePanel"));
const HostErpPanel = lazy(() => import("./HostErpPanel"));
const HostMembersPanel = lazy(() => import("./HostMembersPanel"));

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

const NAV_ITEMS: Array<{
  key: WorkspaceSection;
  label: string;
  description: string;
  icon: typeof FileText;
}> = [
  { key: "office", label: "하나복 오피스", description: "한글·워드·엑셀·PPT 편집", icon: FileText },
  { key: "erp", label: "하나복 행정", description: "예산·지출 조회", icon: Wallet },
  { key: "members", label: "하나복 교적", description: "성도 명부 조회", icon: Users },
];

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
  const [homePref, setHomePref] = useState<HomeView>("home");
  const [prefMessage, setPrefMessage] = useState("");
  const churchName = church?.name ?? "새누리3교회";
  const displayName = profile?.displayName ?? userEmail ?? "승인 사용자";

  useEffect(() => {
    let active = true;
    void ports.preferences
      .get(uid)
      .then((pref) => {
        if (active && pref?.home) setHomePref(pref.home);
      })
      .catch(() => {
        // Ignore preference load failures; default home stays selected.
      });
    return () => {
      active = false;
    };
  }, [ports, uid]);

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
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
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
                <h1 className="text-base font-bold text-slate-900">{churchName} 업무 공간</h1>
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

      <div className="mx-auto grid max-w-7xl gap-5 px-4 py-5 lg:grid-cols-[220px_1fr]">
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
              <option value="office">하나복 오피스</option>
              <option value="erp">하나복 행정</option>
              <option value="members">하나복 교적</option>
            </select>
            {prefMessage && <p className="text-xs text-emerald-800">{prefMessage}</p>}
          </section>
        </aside>

        <main className="min-w-0 space-y-4">
          <div
            role="status"
            className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950"
          >
            <Lock className="h-4 w-4 shrink-0 text-amber-700" />
            <span>
              오피스에서 내 PC 파일(한글·워드·엑셀·PPT) 열기·편집·사본 저장이 가능하며,
              클라우드 저장·전자결재·등록은 신뢰된 서버 연결 후 활성화됩니다.
            </span>
          </div>

          <Suspense
            fallback={
              <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-600">
                화면 모듈을 불러오는 중입니다…
              </div>
            }
          >
            {section === "office" && (
              <HostOfficePanel
                uid={uid}
                userEmail={userEmail}
                displayName={displayName}
                churchName={churchName}
              />
            )}
            {section === "erp" && <HostErpPanel uid={uid} ports={ports} />}
            {section === "members" && (
              <HostMembersPanel
                userEmail={userEmail}
                displayName={displayName}
                churchName={churchName}
                ports={ports}
              />
            )}
          </Suspense>
        </main>
      </div>
    </div>
  );
}
