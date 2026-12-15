import { useEffect, useState, type FormEvent } from "react";
import { Code2, RefreshCw } from "lucide-react";
import { apiRequest, isStandaloneMode } from "../api/client";
import { providers, promptFor, type Provider, type Task } from "./task";

interface Board { pilot?: boolean; participant?: string; admin: boolean; tasks: Task[] }
const card = "rounded-2xl border border-slate-200 bg-white p-5 space-y-4";
const button = "rounded-lg border border-slate-300 px-3 py-2 font-medium hover:bg-slate-50 disabled:opacity-50";
const primary = "rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50";
const input = "mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2";
const priorities = ["", "높음", "보통", "낮음"];
const labels = { OPEN: "참여 가능", RESERVED: "예약 중", SUBMITTED: "PR 제출 · 검증 전" };
const root = "/api/devstudio/";

function TaskForm({ task, save, close }: {
  task?: Task;
  save: (values: object) => void;
  close: () => void;
}) {
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    save({ ...values, priority: Number(values.priority), revision: task?.revision });
  }
  return (
    <form className={card} onSubmit={submit}>
      <h2 className="font-bold text-lg">{task ? "업무 수정" : "새 업무 등록"}</h2>
      <label className="block">업무명<input className={input} name="title" required maxLength={120} defaultValue={task?.title} /></label>
      {([["objective", "목표"], ["allowed_paths", "수정 허용 경로 (한 줄에 하나씩)"], ["acceptance", "완료 조건"]] as const)
        .map(([key, label]) => <label key={key} className="block">{label}
          <textarea className={input} name={key} required maxLength={2000} defaultValue={task?.[key]}
            placeholder={key === "allowed_paths" ? "예: frontend/src/App.tsx" : undefined} />
          {key === "allowed_paths" && <small>frontend/src, frontend/tests, backend/workspace, backend/devstudio, docs 하위 경로만 허용합니다.</small>}
        </label>)}
      <div className="grid gap-3 sm:grid-cols-2">
        <label>우선순위<select name="priority" className={input} defaultValue={task?.priority ?? 2}>
          {[1, 2, 3].map(n => <option key={n} value={n}>{priorities[n]}</option>)}
        </select></label>
        <label>검사<select name="check_id" className={input} defaultValue={task?.check_id}>
          <option value="frontend-build">프론트엔드 테스트 및 빌드</option>
          <option value="backend-tests">Django 테스트</option>
        </select></label>
      </div>
      <p>낮은 위험의 업무만 등록하세요. 개인정보·인증 키·운영 데이터는 입력하지 마세요.</p>
      <div className="flex gap-2"><button className={primary}>저장 및 공개</button>
        <button type="button" className={button} onClick={close}>취소</button></div>
    </form>
  );
}

function MyRun({ task, act }: { task: Task; act: (path: string, data?: object) => void }) {
  const [notice, setNotice] = useState("");
  const run = task.run!;
  const path = `runs/${run.id}/`;
  const prompt = promptFor(task);
  if (!prompt) return <p>예약이 만료되었습니다. 목록을 새로고침하세요.</p>;
  return (
    <div className="space-y-3 border-t border-slate-200 pt-4">
      <p className="font-semibold">내 작업 · {run.provider} · {new Date(run.expires_at).toLocaleString("ko-KR")}까지</p>
      <p>아래 내용을 개인 계정으로 로그인한 공식 도구에 붙여 넣고 직접 실행하세요. 테스트 후 PR 주소를 제출해 주세요.</p>
      <textarea aria-label="작업 프롬프트" className={input} rows={6} readOnly value={prompt} />
      <div className="flex flex-wrap gap-2">
        <button className={primary} onClick={async () => {
          try { await navigator.clipboard.writeText(prompt); setNotice("복사했습니다."); }
          catch { setNotice("자동 복사가 차단됐습니다. 위 내용을 직접 복사하세요."); }
        }}>프롬프트 복사</button>
        <a className={button} download={`CH-${task.id}.txt`} href={"data:text/plain;charset=utf-8," + encodeURIComponent(prompt)}>명세 다운로드</a>
        <button className={button} onClick={() => act(path + "extend/")}>지금부터 2시간 연장</button>
        <button className={button} onClick={() => {
          if (confirm("공식 AI 도구에서 실행을 직접 중단하세요. 업무 예약을 취소할까요?")) act(path + "cancel/");
        }}>예약 취소</button>
      </div>
      <span role="status">{notice}</span>
      <form className="flex flex-wrap items-end gap-2" onSubmit={e => {
        e.preventDefault();
        act(path + "submit/", { pr_url: new FormData(e.currentTarget).get("url") });
      }}>
        <label className="min-w-0 flex-1 basis-60">GitHub PR 주소
          <input className={input} required type="url" name="url" placeholder="https://github.com/kim130727/saenuree3/pull/…" />
        </label>
        <button className={primary}>검토 요청</button>
      </form>
    </div>
  );
}

export default function DevStudio({ userId }: { userId: number }) {
  const [board, setBoard] = useState<Board>();
  const [manage, setManage] = useState(location.pathname.replace(/\/$/, "") === "/dev-studio/admin");
  const [editing, setEditing] = useState<Task | "new">();
  const [provider, setProvider] = useState<Provider>("Codex");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pilot = isStandaloneMode() && location.hostname === "saenuree3.kim130727.workers.dev";
  const standalone = isStandaloneMode() && !pilot;
  const [clientId] = useState(() => {
    if (!pilot) return "";
    const key = "studio-pilot-" + userId;
    const existing = localStorage.getItem(key);
    if (existing) return existing;
    const id = crypto.randomUUID();
    localStorage.setItem(key, id);
    return id;
  });

  function request<T>(path: string, options: RequestInit = {}) {
    return apiRequest<T>(root + path, {
      ...options, headers: clientId ? { "X-Studio-Client": clientId } : {},
    });
  }

  async function refresh() {
    const next = await request<Board>("tasks/");
    setBoard(next);
    if (!next.admin && location.pathname.startsWith("/dev-studio/admin")) switchMode(false);
  }

  function switchMode(admin: boolean) {
    setManage(admin);
    setEditing(undefined);
    history.replaceState(null, "", admin ? "/dev-studio/admin" : "/dev-studio");
  }

  useEffect(() => {
    if (standalone) return;
    const load = () => refresh().catch(() => setError("목록을 불러오지 못했습니다. 로그인 및 서버 연결을 확인하세요."));
    void load();
    if (pilot) return;
    const timer = window.setInterval(load, 30000);
    return () => clearInterval(timer);
  }, [standalone, pilot]);

  async function act(path = "", data: object = {}, method = "POST") {
    setBusy(true);
    setError("");
    try {
      if (path) {
        await request(path, { method, body: JSON.stringify(data) });
        setEditing(undefined);
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "요청에 실패했습니다.");
    } finally { setBusy(false); }
  }

  const admin = board?.admin && manage;
  const tasks = board?.tasks ?? [];
  const mine = tasks.filter(t => t.run?.mine);
  const reserved = mine.some(t => t.status === "RESERVED");
  const list = admin ? tasks : [...mine, ...tasks.filter(t => !t.run?.mine)];
  return (
    <section className="space-y-5 text-sm text-slate-700">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900"><Code2 className="text-indigo-600" />Church Dev Studio</h1>
          <p className="mt-1">교회 플랫폼 개발에 참여하고 작업 결과를 공유하세요.</p>
        </div>
        {board?.admin && <button className={button} onClick={() => switchMode(!manage)}>{admin ? "성도 화면" : "업무 관리"}</button>}
      </header>
      {pilot && <aside className="rounded-xl bg-amber-50 p-4 leading-6 text-amber-950">
        <strong>공개 체험 {board?.participant} · 이 브라우저에서만 내 예약을 관리할 수 있습니다.</strong>
        <p>모두가 업무를 볼 수 있습니다. 가상 데이터만 입력하고 다른 사람이 작성한 프롬프트는 실행 전에 검토하세요.
          업무 관리에서 직접 등록하고, 새로고침 버튼으로 다른 참여자의 변경 사항을 확인하세요.</p>
      </aside>}
      {standalone ? <p className={card}>공동 업무를 예약하려면 Django 서버에 연결한 뒤 교회 계정으로 로그인하세요. 단독 모드에서는 예약할 수 없습니다.</p> :
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        {!admin && <div className={card}>
          <h2 className="font-semibold text-slate-900">AI 도구 선택 · 직접 실행 (guided)</h2>
          <div className="flex flex-wrap gap-2">{providers.map(p =>
            <button key={p} aria-pressed={provider === p} className={provider === p ? primary : button}
              onClick={() => setProvider(p)}>{p}</button>)}</div>
          <p>새 예약에 적용됩니다. 개인 구독 한도와 로그인 상태는 공식 도구에서 확인하세요. 한도가 소진되면 중단하세요. 유료 API로 자동 전환하지 않습니다.</p>
          <p className="text-indigo-700">예약은 한 번에 1건, 기본 2시간입니다. 실제 교인 정보나 비밀번호는 입력하지 마세요.</p>
        </div>}
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="mr-auto text-base font-bold">{admin ? "업무 관리" : `참여 가능 ${tasks.filter(t => t.status === "OPEN").length}건 · 내 PR 제출 ${mine.filter(t => t.status === "SUBMITTED").length}건`}</h2>
          <button className={button} onClick={() => act()} aria-label="목록 새로고침"><RefreshCw size={16}/></button>
          {admin && !editing && <button className={primary} onClick={() => setEditing("new")}>+ 업무 등록</button>}
        </div>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}
        {admin && editing && <TaskForm key={editing === "new" ? "new" : editing.id}
          task={editing === "new" ? undefined : editing} close={() => setEditing(undefined)}
          save={data => editing === "new" ? act("tasks/", data) : act(`tasks/${editing.id}/`, data, "PUT")} />}
        {!board && !error && <p>업무를 불러오는 중…</p>}
        {board && !tasks.length && !editing && <p className={card}>{admin ? "첫 업무를 등록해 참여를 시작하세요." : "공개된 업무가 없습니다. 업무를 등록하면 여기에 표시됩니다."}</p>}
        {list.map(task => <article key={task.id} className={card + " break-words"}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-indigo-50 px-2 py-1 font-medium text-indigo-800">{labels[task.status]}</span>
            <span>CH-{task.id} · 우선순위 {priorities[task.priority]}</span>
            {admin && task.run && <span>{task.run.participant} · {task.run.provider}</span>}
          </div>
          <h3 className="text-lg font-bold text-slate-900">{task.title}</h3>
          <p className="whitespace-pre-wrap">{task.objective}</p>
          <details className="rounded-lg bg-slate-50 p-3">
            <summary className="cursor-pointer font-medium">수정 범위 및 완료 조건</summary>
            <p className="my-2 whitespace-pre-wrap font-mono">{task.allowed_paths}</p>
            <p className="whitespace-pre-wrap">{task.acceptance}</p>
            <p className="mt-2">필수 검사 · {task.check_id}</p>
          </details>
          {admin && task.owned && task.status === "SUBMITTED" &&
            <button className={button} onClick={() => {
              if (confirm("제출된 체험 업무를 목록에서 숨길까요?")) act(`tasks/${task.id}/`, { revision: task.revision }, "DELETE");
            }}>목록에서 숨기기</button>}
          {task.status === "OPEN" && (!admin || task.owned !== false) && (admin ? <div className="flex gap-2">
            <button className={button} disabled={!!editing} onClick={() => setEditing(task)}>수정</button>
            <button className={button} disabled={!!editing} onClick={() => {
              if (confirm("이 업무를 목록에서 삭제할까요?")) act(`tasks/${task.id}/`, { revision: task.revision }, "DELETE");
            }}>삭제</button>
          </div> : <button className={primary} disabled={reserved}
            onClick={() => act(`tasks/${task.id}/claim/`, { provider, revision: task.revision })}>{provider}로 참여하기</button>)}
          {!admin && task.run?.mine && task.status === "RESERVED" && <MyRun key={task.run.id} task={task} act={act} />}
          {task.run?.pr_url && <a className="block font-semibold text-indigo-700 underline" href={task.run.pr_url} target="_blank" rel="noreferrer">GitHub에서 PR 및 검사 결과 확인 ↗</a>}
        </article>)}
      </fieldset>}
    </section>
  );
}
