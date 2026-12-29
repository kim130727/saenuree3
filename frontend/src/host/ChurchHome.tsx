import { Suspense, lazy, useEffect, useState } from "react";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { LoginView } from "../components/LoginView";
import { PublicChurchHome } from "../components/PublicChurchHome";
import { AdminUpdateStatusView } from "./AdminUpdateStatusView";
import type { ChurchSettings } from "./firestore";
import type { UserProfileSummary } from "./ports";
import { auth, workspacePorts } from "./services";
import type { WorkspaceSection } from "./WorkspaceReadOnlyView";

const WorkspaceReadOnlyView = lazy(() => import("./WorkspaceReadOnlyView"));

type PageRoute =
  | { kind: "home" }
  | { kind: "login" }
  | { kind: "signup" }
  | { kind: "updates" }
  | { kind: "workspace"; section: WorkspaceSection };

type AccessState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "approved"; church: ChurchSettings | null; profile: UserProfileSummary | null }
  | { status: "pending" }
  | { status: "unavailable" }
  | { status: "error" };

function parseRoute(): PageRoute {
  const path = location.pathname.replace(/[/]$/, "");
  if (location.hash === "#signup" || path === "/accounts/signup") return { kind: "signup" };
  if (location.hash === "#login" || path === "/accounts/login") return { kind: "login" };
  if (location.hash === "#updates") return { kind: "updates" };
  if (location.hash === "#workspace" || location.hash.startsWith("#workspace/")) {
    const sub = location.hash.slice("#workspace/".length);
    const section: WorkspaceSection =
      sub === "erp" || sub === "members" || sub === "office" ? sub : "office";
    return { kind: "workspace", section };
  }
  return { kind: "home" };
}

const HANABOK_APP_URL =
  (import.meta.env.VITE_HANABOK_APP_URL as string | undefined)?.trim() ||
  "https://hanabok-os.pages.dev/c/saenuree3";

export function ChurchHome() {
  const [page, setPage] = useState<PageRoute>(parseRoute);
  const [user, setUser] = useState<User | null | undefined>(auth ? undefined : null);
  const [accessState, setAccessState] = useState<AccessState>({ status: "idle" });
  const [logoutError, setLogoutError] = useState(false);

  useEffect(() => {
    if (location.pathname.startsWith("/accounts/")) {
      const next = parseRoute();
      history.replaceState(null, "", "/#" + next.kind);
    }
    const change = () => setPage(parseRoute());
    window.addEventListener("hashchange", change);
    const stop = auth && onAuthStateChanged(auth, setUser, () => setUser(null));
    return () => {
      stop?.();
      window.removeEventListener("hashchange", change);
    };
  }, []);

  useEffect(() => {
    if (user && (page.kind === "login" || page.kind === "signup")) {
      history.replaceState(null, "", "/");
      setPage({ kind: "home" });
    }
  }, [user, page.kind]);

  useEffect(() => {
    if (!user) {
      setAccessState({ status: "idle" });
      return;
    }
    if (!workspacePorts) {
      setAccessState({ status: "unavailable" });
      return;
    }
    let active = true;
    setAccessState({ status: "checking" });
    void workspacePorts.access
      .checkApproval(user.uid)
      .then((result) => {
        if (!active) return;
        if (result.approved) {
          setAccessState({
            status: "approved",
            church: result.church,
            profile: result.profile,
          });
        } else {
          setAccessState({ status: "pending" });
        }
      })
      .catch(() => {
        if (active) setAccessState({ status: "error" });
      });
    return () => {
      active = false;
    };
  }, [user]);

  async function logout() {
    if (!auth) return;
    setLogoutError(false);
    try {
      await signOut(auth);
      if (page.kind === "workspace") {
        history.replaceState(null, "", "/");
        setPage({ kind: "home" });
      }
    } catch {
      setLogoutError(true);
    }
  }

  if (page.kind === "updates") {
    return <AdminUpdateStatusView userEmail={user?.email ?? null} />;
  }

  if ((page.kind === "login" || page.kind === "signup") && user === null) {
    return <LoginView key={page.kind} auth={auth} signup={page.kind === "signup"} />;
  }

  if (page.kind === "workspace") {
    if (user === undefined || accessState.status === "checking") {
      return (
        <main className="min-h-screen grid place-items-center bg-slate-50 p-6 text-sm text-slate-600">
          업무 공간 권한을 확인하는 중입니다…
        </main>
      );
    }
    if (user === null) {
      return <LoginView key="login" auth={auth} signup={false} />;
    }
    if (accessState.status !== "approved" || !workspacePorts) {
      return (
        <main className="min-h-screen grid place-items-center bg-slate-50 px-4 py-8">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-sm">
            <h1 className="text-lg font-bold text-slate-900">업무 공간 승인 대기</h1>
            <p role="status" className="text-sm text-slate-600">
              {accessState.status === "error"
                ? "업무 권한을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요."
                : "현재 계정은 교회 업무 공간 접근 권한이 아직 승인되지 않았습니다. 교회 관리자에게 승인을 요청해 주세요."}
            </p>
            <div className="flex items-center gap-2 pt-2">
              <a
                href="#home"
                className="rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-900"
              >
                교회 홈으로
              </a>
              <button
                type="button"
                onClick={logout}
                className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                로그아웃
              </button>
            </div>
          </div>
        </main>
      );
    }

    return (
      <Suspense
        fallback={
          <main className="min-h-screen grid place-items-center bg-slate-50 p-6 text-sm text-slate-600">
            업무 공간을 불러오는 중입니다…
          </main>
        }
      >
        <WorkspaceReadOnlyView
          section={page.section}
          uid={user.uid}
          userEmail={user.email ?? null}
          church={accessState.church}
          profile={accessState.profile}
          ports={workspacePorts}
          onSelectSection={(nextSection) => {
            location.hash = `#workspace/${nextSection}`;
          }}
          onLogout={logout}
        />
      </Suspense>
    );
  }

  const notice =
    user && accessState.status === "pending" ? (
      <p role="status" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950">
        로그인되었습니다. 교회 업무 공간(오피스·행정·교적)은 관리자 승인 후 이용하실 수 있습니다.
      </p>
    ) : user && accessState.status === "error" ? (
      <p role="status" className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-900">
        업무 권한을 확인하지 못했습니다. 잠시 후 새로고침해 주세요.
      </p>
    ) : null;

  return (
    <PublicChurchHome
      notice={notice}
      account={
        <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
          {user === undefined ? (
            <span role="status">계정 확인 중…</span>
          ) : user ? (
            <>
              <a
                href={HANABOK_APP_URL}
                target="_blank"
                rel="noreferrer"
                className="rounded-xl bg-emerald-800 px-3 py-2 text-white hover:bg-emerald-900"
              >
                하나복 업무 포털
              </a>
              <span className="hidden lg:block max-w-48 truncate">{user.email}</span>
              <button onClick={logout} className="rounded-xl border border-emerald-800 px-3">
                로그아웃
              </button>
              {logoutError && <span role="alert">로그아웃에 실패했습니다. 다시 시도해 주세요.</span>}
            </>
          ) : auth ? (
            <>
              <a
                href={HANABOK_APP_URL}
                target="_blank"
                rel="noreferrer"
                className="hidden sm:inline-block rounded-xl border border-emerald-800 px-3 py-2 text-emerald-900 hover:bg-emerald-50"
              >
                업무 포털
              </a>
              <a href="#login" className="py-3">
                로그인
              </a>
              <a href="#signup" className="rounded-xl bg-emerald-800 px-3 py-3 text-white">
                회원가입
              </a>
            </>
          ) : (
            <>
              <a
                href={HANABOK_APP_URL}
                target="_blank"
                rel="noreferrer"
                className="rounded-xl bg-emerald-800 px-3 py-2 text-white hover:bg-emerald-900"
              >
                하나복 업무 포털
              </a>
              <a href="tel:0428260699">전화 문의</a>
            </>
          )}
        </div>
      }
    />
  );
}
