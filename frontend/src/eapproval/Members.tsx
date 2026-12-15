import { useEffect, useState, type FormEvent } from "react";
import { accounts, api, base, errorText, type Member } from "./api";
import { Banner, Header, button, input, panel, primary } from "./common";

const courses = {
  pungsam_cho: "풍삶초",
  pungsam_first: "풍삶첫",
  pungsam_gi: "풍삶기",
  leader_course: "이끄미 수료",
};
const stages: Record<string, string> = { "": "미진행", ING: "진행", DONE: "완료", GRAD: "수료" };
export function Profile({ me, password = false }: { me: Member; password?: boolean }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const profile = me.profile || {};
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    setSaved(false);
    if (password && data.password !== data.repeat) {
      setError("새 비밀번호가 서로 다릅니다.");
      return;
    }
    delete data.repeat;
    setBusy(true);
    setError("");
    try {
      await api(password ? "password" : "profile", data);
      if (password) form.reset();
      setSaved(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className={panel} onSubmit={submit}>
      <Header title={password ? "비밀번호 변경" : "내 프로필"}>
        <a className={button} href={accounts + (password ? "profile/" : "password/change/")}>
          {password ? "내 프로필" : "비밀번호 변경"}
        </a>
      </Header>
      <p>
        {me.username} · {me.chair ? "위원장" : "일반회원"}
        {me.staff ? " · 직원" : ""}
      </p>
      {password ? (
        <div className="max-w-md space-y-3">
          <label className="block">
            현재 비밀번호
            <input className={input} type="password" name="old" autoComplete="current-password" required />
          </label>
          <label className="block">
            새 비밀번호 (문자 포함 10자 이상)
            <input
              className={input}
              type="password"
              name="password"
              minLength={10}
              maxLength={256}
              required
              autoComplete="new-password"
            />
          </label>
          <label className="block">
            새 비밀번호 확인
            <input className={input} type="password" name="repeat" required autoComplete="new-password" />
          </label>
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <label>
              이름
              <input className={input} name="full_name" defaultValue={profile.full_name} maxLength={150} />
            </label>
            <label>
              전화번호
              <input
                type="tel"
                className={input}
                name="phone"
                defaultValue={profile.phone || ""}
                maxLength={20}
              />
            </label>
            <label>
              이메일
              <input type="email" className={input} name="email" defaultValue={me.email} maxLength={254} />
            </label>
            <label>
              이끄미 현황
              <input
                className={input}
                name="leader_status"
                defaultValue={profile.leader_status}
                maxLength={100}
              />
            </label>
          </div>
          <h2 className="font-bold pt-3 border-t border-slate-200">양육 과정</h2>
          {Object.entries(courses).map(([key, label]) => (
            <div key={key} className="grid grid-cols-2 gap-3">
              <label>
                {label}
                <select className={input} name={key} defaultValue={profile[key]}>
                  {Object.entries(stages).map(([v, t]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {label} 수료일
                <input
                  className={input}
                  name={key + "_date"}
                  defaultValue={profile[key + "_date"]}
                  maxLength={50}
                  placeholder="YYYY-MM-DD"
                />
              </label>
            </div>
          ))}
        </>
      )}
      <Banner message={error} />
      {saved && (
        <p role="status" className="text-emerald-700">
          변경 사항을 저장했습니다.
        </p>
      )}
      <button className={primary} disabled={busy}>
        {busy ? "저장 중…" : "저장"}
      </button>
    </form>
  );
}

export function Members({ me, chairPage }: { me: Member; chairPage: boolean }) {
  const [users, setUsers] = useState<Member[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [only, setOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const manage = chairPage ? me.chair || me.superuser : me.staff;
  async function load() {
    setUsers(await api<Member[]>("members"));
  }
  useEffect(() => {
    void load().catch((e) => setError(errorText(e)));
  }, []);
  async function appoint(m: Member) {
    if (!confirm(m.name + " 님의 위원장 권한을 " + (m.chair ? "해제" : "부여") + "하시겠습니까?")) return;
    setBusy(true);
    setError("");
    try {
      await api("group", { id: m.id, appoint: !m.chair });
      if (m.id === me.id) location.assign(base + "docs/");
      else await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  if (chairPage && !manage) return <Banner message="위원장 또는 최고관리자만 접근할 수 있습니다." />;
  const list = users.filter(
    (m) =>
      (!only || m.chair) &&
      [m.name, m.username, m.email, m.profile?.phone, m.chair ? "위원장" : "일반회원"]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  return (
    <section className={panel}>
      <Header title={chairPage ? "위원장 관리" : "회원 검색"}>
        <span>위원장 {users.filter((m) => m.chair).length}명</span>
      </Header>
      <p className="text-slate-500">
        {manage
          ? "위원장으로 임명하면 결재선에 지정할 수 있고 다른 위원장을 관리할 수 있습니다."
          : "본인과 결재선에 지정할 수 있는 위원장을 표시합니다."}
      </p>
      <div className="flex flex-wrap gap-3 items-center">
        <input
          className={input + " flex-1 basis-52"}
          type="search"
          placeholder="이름 또는 아이디 검색"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <label>
          <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> 위원장만
        </label>
      </div>
      <Banner message={error} />
      {!list.length && <p>표시할 회원이 없습니다.</p>}
      {list.map((m) => (
        <div key={m.id} className="border-t border-slate-200 pt-4 space-y-2 break-words">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-auto">
              <strong>{m.name}</strong> · {m.username} {m.staff ? "· 직원" : ""}
            </span>
            {m.chair && <span className="text-indigo-700 bg-indigo-50 px-2 py-1 rounded-md">위원장</span>}
            {manage && (
              <button disabled={busy} className={button} onClick={() => void appoint(m)}>
                {m.chair ? "위원장 해제" : "위원장 임명"}
              </button>
            )}
          </div>
          {m.profile && (
            <details>
              <summary className="cursor-pointer text-slate-600">프로필 보기</summary>
              <div className="p-3 bg-slate-50 rounded-lg mt-2 grid sm:grid-cols-2 gap-2">
                <p>전화번호 · {m.profile.phone || "미입력"}</p>
                <p>이메일 · {m.email || "미입력"}</p>
                {Object.entries(courses).map(([key, label]) => (
                  <p key={key}>
                    {label} · {stages[m.profile![key]]} {m.profile![key + "_date"]}
                  </p>
                ))}
                <p>이끄미 현황 · {m.profile.leader_status || "미입력"}</p>
              </div>
            </details>
          )}
        </div>
      ))}
    </section>
  );
}
