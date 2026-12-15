import { useEffect, useState } from "react";
import { CheckCheck, LogOut, PenLine } from "lucide-react";
import { LoginView } from "../components/LoginView";
import { accounts, api, base, boxes, errorText, type Member } from "./api";
import { Banner, button, primary } from "./common";
import { DocumentPage, Documents, Editor } from "./Documents";
import { Members, Profile } from "./Members";

const path = location.pathname.replace(/\/?$/, "/");
function Page({ me }: { me: Member }) {
  const match = path.match(/^\/approvals\/(?:documents\/)?(\d+)\/(redraft\/(?:edit\/)?)?$/);
  if (match) return <DocumentPage id={Number(match[1])} edit={!!match[2]} />;
  if (path === base + "new/") return <Editor />;
  if (path === base + "admin/chair/" || path === accounts + "profiles/")
    return <Members me={me} chairPage={path.startsWith(base)} />;
  if (path.startsWith(accounts + "profile/") || path.startsWith(accounts + "password/"))
    return <Profile me={me} password={path.includes("password")} />;
  const folder =
    (Object.keys(boxes) as (keyof typeof boxes)[]).find((k) => path === base + k + "/") || "docs";
  return <Documents me={me} folder={folder} />;
}
export default function Portal() {
  const [me, setMe] = useState<Member | null>();
  const [error, setError] = useState("");
  async function logout() {
    try {
      await api("logout");
      location.replace(accounts + "login/");
    } catch (e) {
      setError(errorText(e));
    }
  }
  useEffect(() => {
    let active = true;
    const check = () =>
      api<Member>("me")
        .then((user) => {
          if (active) setMe(user);
        })
        .catch((e) => {
          if (active) {
            setMe(null);
            if (!errorText(e).includes("로그인해")) setError(errorText(e));
          }
        });
    void check();
    const restore = (e: PageTransitionEvent) => {
      if (e.persisted) location.reload();
    };
    window.addEventListener("pageshow", restore);
    return () => {
      active = false;
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  if (me === undefined)
    return (
      <div className="p-8">
        전자결재를 불러오는 중…
        <Banner message={error} />
      </div>
    );
  if (!me)
    return (
      <>
        <Banner message={error} />
        <LoginView member churchName="새누리3교회" onBackToHome={() => location.assign("/")} />
      </>
    );
  const nav = [
    ...Object.entries(boxes).map(([k, v]) => [base + k + "/", v]),
    [accounts + "profile/", "내 프로필"],
    [accounts + "profiles/", "회원 검색"],
    ...(me.chair || me.superuser ? [[base + "admin/chair/", "위원장 관리"]] : []),
  ];
  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 text-sm">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 py-4 flex flex-wrap items-center gap-3">
          <a href={base + "docs/"} className="inline-flex items-center gap-2 text-lg font-bold mr-auto">
            <CheckCheck className="p-2 w-10 h-10 rounded-xl bg-indigo-600 text-white" />
            새누리3교회 전자결재
          </a>
          <a className="text-slate-600" href="/">
            홈페이지
          </a>
          <a className="font-semibold break-all" href={accounts + "profile/"}>
            {me.name}
            {me.chair ? " · 위원장" : ""}
          </a>
          <button className={button} onClick={() => void logout()}>
            <LogOut size={15} />
            로그아웃
          </button>
        </div>
      </header>
      <div className="max-w-6xl mx-auto px-4 py-5 md:py-8 grid md:grid-cols-[190px_minmax(0,1fr)] gap-5">
        <nav className="flex flex-wrap gap-1.5 md:flex-col md:items-stretch self-start">
          <a className={primary + " md:mb-3"} href={base + "new/"}>
            <PenLine size={16} />새 기안
          </a>
          {nav.map(([href, text]) => (
            <a
              key={href}
              href={href}
              className={
                "rounded-lg px-3 py-2.5 font-medium " +
                (path === href ? "bg-indigo-100 text-indigo-800" : "hover:bg-white text-slate-600")
              }
            >
              {text}
            </a>
          ))}
        </nav>
        <main className="min-w-0 space-y-4">
          <Banner message={error} />
          <Page me={me} />
          <p className="text-xs text-slate-500">
            회원 전자결재 시험 운영 중 · 가상 데이터만 사용하세요. 공유 기기에서는 로그아웃하세요.
          </p>
        </main>
      </div>
    </div>
  );
}
