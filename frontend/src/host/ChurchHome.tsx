import { useEffect, useState } from "react";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { LoginView } from "../components/LoginView";
import { PublicChurchHome } from "../components/PublicChurchHome";
import { auth, workspacePorts } from "./services";

type PageRoute =
  | { kind: "home" }
  | { kind: "login" }
  | { kind: "signup" };

type AccessState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "approved" }
  | { status: "pending" }
  | { status: "unavailable" }
  | { status: "error" };

function parseRoute(): PageRoute {
  const path = location.pathname.replace(/[/]$/, "");
  if (location.hash === "#signup" || path === "/accounts/signup") return { kind: "signup" };
  if (location.hash === "#login" || path === "/accounts/login") return { kind: "login" };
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
          setAccessState({ status: "approved" });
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
    } catch {
      setLogoutError(true);
    }
  }

  if ((page.kind === "login" || page.kind === "signup") && user === null) {
    return <LoginView key={page.kind} auth={auth} signup={page.kind === "signup"} />;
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
