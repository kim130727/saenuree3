import { useEffect, useRef, useState } from "react";
import { RefreshCw, PenLine } from "lucide-react";
import { ApprovalSubmitModal } from "../components/ApprovalSubmitModal";
import { approvalRequest, folders, labels, loadBoard, nameOf, type Approval, type Board } from "./pilot";

const tabs = { inbox: "결재 대기", mine: "내 기안 문서", received: "수신/열람", completed: "완료", rejected: "반려", all: "전체" };
type Folder = keyof typeof tabs;
const button = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";
const primary = "rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50";
const date = (value: string) => new Date(value).toLocaleString("ko-KR");
const names = (ids: number[]) => ids.map(nameOf).join(", ") || "없음";

function Detail({ doc, actor, reload }: { doc: Approval; actor: number; reload: () => Promise<void> }) {
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function decide(action: "approve" | "reject") {
    if (action === "reject" && !comment.trim()) { setError("반려 사유를 입력하세요."); return; }
    setBusy(true);
    setError("");
    try {
      await approvalRequest(doc.id + "/decision/", { action, comment });
      setComment("");
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "처리에 실패했습니다.");
    } finally { setBusy(false); }
  }
  return <div className="border-t border-slate-200 p-4 space-y-4 text-sm">
    <div>
      <h3 className="font-bold mb-2">기안 내용</h3>
      <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-4">{doc.body}</p>
    </div>
    <div className="space-y-1">
      <h3 className="font-bold">결재선</h3>
      <p>동시 협의 · {names(doc.line.consultants)}</p>
      <p>순차 결재 · {doc.line.approvers.map(nameOf).join(" → ") || "없음"}</p>
      <p>완료 후 수신 · {names(doc.line.receivers)}</p>
      {!!doc.pending.length && <p className="text-indigo-700 font-semibold">처리 대기 · {names(doc.pending)}</p>}
    </div>
    <div>
      <h3 className="font-bold mb-2">처리 이력</h3>
      <ol className="space-y-2 border-l-2 border-indigo-100 pl-3">
        <li>{nameOf(doc.author)} · 상신 <small>{date(doc.created_at)}</small></li>
        {doc.decisions.map(d => <li key={d.actor}>
          <strong>{nameOf(d.actor)} · {d.action === "reject" ? "반려" : doc.line.consultants.includes(d.actor) ? "협의 완료" : "승인"}</strong> <small>{date(d.time)}</small>
          {d.comment && <p className="mt-1 whitespace-pre-wrap">{d.comment}</p>}
        </li>)}
      </ol>
    </div>
    {doc.pending.includes(actor) && <fieldset disabled={busy} className="space-y-2">
      <label className="block">처리 의견 (반려 시 필수)
        <textarea value={comment} onChange={e => setComment(e.target.value)} maxLength={500}
          className="block w-full p-2 mt-1 rounded-lg border border-slate-300" />
      </label>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button className={primary} onClick={() => void decide("approve")}>{doc.line.consultants.includes(actor) ? "협의 완료" : "승인"}</button>
        <button className={button + " text-red-700"} onClick={() => void decide("reject")}>반려</button>
      </div>
    </fieldset>}
  </div>;
}

export function ApprovalBoard({ hash }: { hash: string }) {
  const [data, setData] = useState<Board>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);
  const id = Number(hash.match(/^#approvals-(\d+)$/)?.[1]);
  const tab = hash.slice("#approvals-".length);
  const folder: Folder = Object.hasOwn(tabs, tab) ? tab as Folder : "all";
  const docs = data ? folders(data) : null;
  async function refresh() {
    const current = ++requestId.current;
    setLoading(true);
    try {
      const next = await loadBoard();
      if (current !== requestId.current) return;
      setData(next);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "목록을 가져오지 못했습니다.");
    } finally { if (current === requestId.current) setLoading(false); }
  }
  useEffect(() => {
    void refresh();
    const focus = () => void refresh();
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, []);
  const list = docs?.[folder] ?? [];
  return <section className="space-y-4 text-slate-800">
    <header className="flex flex-wrap gap-2 items-center">
      <h1 className="text-xl font-bold mr-auto">전자결재 · 공개 체험</h1>
      <a className={button} href="/approvals/docs/">회원 전자결재 열기</a>
      <button className={button} aria-label="결재함 새로고침" disabled={loading} onClick={() => void refresh()}><RefreshCw size={17}/></button>
      <a className={primary + " flex items-center gap-2"} href="#approvals-new"><PenLine size={16}/>새 결재 상신</a>
    </header>
    <aside className="bg-indigo-50 rounded-xl p-4 text-sm leading-6 text-indigo-950">
      <strong>{data?.actor ? "내 번호 · " + nameOf(data.actor) : "공개 체험 전자결재"}</strong>
      <p>다른 브라우저에서도 전자결재를 열면 참여 번호가 생깁니다. 혼자 시험할 때는 본인을 결재자로 선택하세요.</p>
      <p>브라우저와 계정별로 구분되며 사이트 데이터를 지우면 접근할 수 없습니다. 가상 정보만 사용하세요.</p>
    </aside>
    <nav className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-3" aria-label="결재함">
      {(Object.keys(tabs) as Folder[]).map(key => <a key={key} href={"#approvals-" + key}
        aria-current={key === folder ? "page" : undefined} className={key === folder ? primary : button}>{tabs[key]} {docs?.[key].length ?? 0}</a>)}
    </nav>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {loading && <p role="status" className="text-sm text-slate-600">결재함을 불러오는 중…</p>}
    {data && !list.length && <p className="p-8 text-center bg-white rounded-xl text-sm">이 결재함에 문서가 없습니다.</p>}
    {id > 0 && data && !loading && !list.some(d => d.id === id) && <p>이 브라우저에서 열 수 없는 문서입니다.</p>}
    {list.map(doc => <article key={doc.id} className="rounded-xl border border-slate-200 bg-white break-words">
      <a className="block p-4 space-y-1" href={doc.id === id ? "#approvals-all" : "#approvals-" + doc.id}>
        <div className="flex items-start gap-3 justify-between">
          <h2 className="font-semibold min-w-0">#{doc.id} {doc.title}</h2>
          <span className={"shrink-0 text-sm " + (doc.status === "REJECTED" ? "text-red-700" : "text-indigo-700")}>
            {data?.actor && doc.pending.includes(data.actor) ? "내 처리 차례" : labels[doc.status]}</span>
        </div>
        <p className="text-xs text-slate-500">{nameOf(doc.author)} · {date(doc.updated_at)}</p>
      </a>
      {doc.id === id && data?.actor && <Detail doc={doc} actor={data.actor} reload={refresh}/>}
    </article>)}
    {hash === "#approvals-new" && <ApprovalSubmitModal targetType="draft" targetId={0} defaultTitle=""
      onSubmitted={refresh} onClose={() => {
        if (location.hash === "#approvals-new") location.hash = "#approvals-all";
      }} />}
  </section>;
}
