import { useEffect, useState } from "react";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { LoginView } from "../components/LoginView";
import { PublicChurchHome } from "../components/PublicChurchHome";
import { AdminUpdateStatusView } from "./AdminUpdateStatusView";
import { auth } from "./services";

function route() {
  const path = location.pathname.replace(/[/]$/, "");
  if (location.hash === "#signup" || path === "/accounts/signup") return "signup";
  if (location.hash === "#login" || path === "/accounts/login") return "login";
  if (location.hash === "#updates") return "updates";
  return "home";
}

export function ChurchHome() {
  const [page, setPage] = useState(route);
  const [user, setUser] = useState<User | null | undefined>(auth ? undefined : null);
  const [logoutError, setLogoutError] = useState(false);

  useEffect(() => {
    if (location.pathname.startsWith("/accounts/")) history.replaceState(null, "", "/#" + route());
    const change = () => setPage(route());
    window.addEventListener("hashchange", change);
    const stop = auth && onAuthStateChanged(auth, setUser, () => setUser(null));
    return () => {
      stop?.();
      window.removeEventListener("hashchange", change);
    };
  }, []);

  useEffect(() => {
    if (user && (page === "login" || page === "signup")) {
      history.replaceState(null, "", "/");
      setPage("home");
    }
  }, [user, page]);

  if (page === "updates") {
    return <AdminUpdateStatusView userEmail={user?.email ?? null} />;
  }

  if (page !== "home" && user === null) {
    return <LoginView key={page} auth={auth} signup={page === "signup"} />;
  }

  async function logout() {
    if (!auth) return;
    setLogoutError(false);
    try {
      await signOut(auth);
    } catch {
      setLogoutError(true);
    }
  }

  return <PublicChurchHome account={
    <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
      {user === undefined ? <span role="status">계정 확인 중…</span> : user ? <>
        <a href="#updates" className="hidden lg:inline-block rounded-xl border border-slate-300 px-3 py-1 text-slate-700 hover:bg-slate-50">업데이트 현황</a>
        <span className="hidden lg:block max-w-48 truncate">{user.email}</span>
        <button onClick={logout} className="rounded-xl border border-emerald-800 px-3">로그아웃</button>
        {logoutError && <span role="alert">로그아웃에 실패했습니다. 다시 시도해 주세요.</span>}
      </> : auth ? <>
        <a href="#login" className="py-3">로그인</a>
        <a href="#signup" className="rounded-xl bg-emerald-800 px-3 py-3 text-white">회원가입</a>
      </> : <a href="tel:0428260699">전화 문의</a>}
    </div>
  } />;
}
