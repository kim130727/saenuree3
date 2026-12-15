import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Download, Paperclip, Plus, Search, X } from "lucide-react";
import {
  api,
  base,
  boxes,
  csv,
  download,
  downloadAll,
  errorText,
  formatDate,
  roles,
  save,
  sizeText,
  upload,
  type Detail,
  type Member,
  type Role,
  type Summary,
} from "./api";
import { Banner, Header, Tag, button, input, panel, primary } from "./common";

export function Documents({ me, folder }: { me: Member; folder: keyof typeof boxes }) {
  const [all, setAll] = useState<Summary[]>();
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    void api<Summary[]>("list")
      .then(setAll)
      .catch((e) => setError(errorText(e)));
  }, []);
  const items = (all || []).filter(
    (d) =>
      ({
        docs: d.created_by_id === me.id,
        inbox: d.pending,
        received: d.received,
        completed: d.status === "COMPLETED",
        rejected: d.status === "REJECTED",
      })[folder] &&
      [d.id, d.title, d.content, d.created_by].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );
  const exportCsv = () => save(new Blob([csv(items)], { type: "text/csv;charset=utf-8" }), folder + ".csv");
  return (
    <section className={panel}>
      <Header title={boxes[folder] + " · " + items.length}>
        <button className={button} onClick={exportCsv} disabled={!all}>
          <Download size={16} />
          CSV 내보내기
        </button>
        <a className={primary} href={base + "new/"}>
          <Plus size={17} />새 결재 상신
        </a>
      </Header>
      <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-3 text-indigo-700">
        <Search size={18} />
        <input
          className={input}
          type="search" aria-label="결재 문서 검색"
          placeholder="문서번호, 제목, 내용, 기안자 검색"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <Banner message={error} />
      {!error && !items.length && (
        <p className="py-10 text-center text-slate-500">
          {all ? "해당 문서가 없습니다." : "문서를 불러오는 중…"}
        </p>
      )}
      <div className="divide-y divide-slate-200">
        {items.map((d) => (
          <a href={base + d.id + "/"} key={d.id} className="flex gap-3 items-center py-4 px-2 rounded-lg hover:bg-indigo-50">
            <Tag value={d.status} />
            <div className="min-w-0 flex-1">
              <h2 className="truncate font-semibold text-base">{d.title}</h2>
              <div className="text-xs text-slate-500 mt-1">
                #{d.id} · {d.created_by} · {formatDate(d.updated_at)}
                {d.pending && <strong className="text-indigo-700"> · 내 처리 차례</strong>}
              </div>
            </div>
            {d.attached && <Paperclip size={16} />}
          </a>
        ))}
      </div>
    </section>
  );
}

const roleKeys = Object.keys(roles) as Role[];
export function Editor({ doc }: { doc?: Detail }) {
  const [users, setUsers] = useState<Member[]>([]);
  const [filter, setFilter] = useState("");
  const [line, setLine] = useState<Record<Role, number[]>>(() => ({
    CONSULT: [],
    APPROVE: [],
    RECEIVE: [],
    ...Object.fromEntries(
      roleKeys.map((role) => [role, doc?.lines.filter((l) => l.role === role).map((l) => l.user_id) || []]),
    ),
  }));
  const [files, setFiles] = useState<File[]>([]);
  const [remove, setRemove] = useState<number[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [requestId] = useState(() => crypto.randomUUID());
  const uploaded = useRef(new Map<File, string>());
  useEffect(() => {
    void api<Member[]>("members")
      .then((ms) => setUsers(ms.filter((m) => m.chair)))
      .catch((e) => setError(errorText(e)));
  }, []);
  if (doc && (!doc.owner || doc.status !== "DRAFT"))
    return <Banner message="본인의 회수 문서나 임시 문서만 수정할 수 있습니다." />;
  function order(role: Role, index: number, by: number) {
    const next = [...line[role]];
    const [item] = next.splice(index, 1);
    if (by) next.splice(index + by, 0, item);
    setLine({ ...line, [role]: next });
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const op = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)?.value || "draft";
    if (op === "submit" && !line.APPROVE.length) {
      setError("결재자를 한 명 이상 선택하세요.");
      return;
    }
    const data = Object.fromEntries(new FormData(e.currentTarget));
    if (!String(data.title).trim()) {
      setError("제목을 입력하세요.");
      return;
    }
    setError("");
    setBusy("저장 중…");
    try {
      const uploads: string[] = [];
      for (const f of files) {
        setBusy("첨부 전송 중 · " + f.name);
        if (!uploaded.current.has(f)) uploaded.current.set(f, await upload(f));
        uploads.push(uploaded.current.get(f)!);
      }
      const result = await api<{ id: number }>(op, {
        ...data,
        ...line,
        request_id: requestId,
        id: doc?.id,
        rev: doc?.rev,
        uploads,
        remove,
      });
      location.assign(base + result.id + "/");
    } catch (e) {
      setError(errorText(e));
      setBusy("");
    }
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <Header title={doc ? "수정 및 재상신 · #" + doc.id : "새 결재 상신"}>
        <a className={button} href={base + (doc?.id || "docs") + "/"}>
          취소
        </a>
      </Header>
      <fieldset disabled={!!busy} className="min-w-0 space-y-4">
        <section className={panel}>
          <label className="block font-semibold">
            결재 제목
            <input
              className={input + " mt-2"}
              required
              name="title"
              maxLength={200}
              defaultValue={doc?.title}
            />
          </label>
          <label className="block font-semibold">
            기안 내용
            <textarea
              className={input + " mt-2 font-normal"}
              name="content"
              rows={7}
              maxLength={50000}
              defaultValue={doc?.content}
            />
          </label>
        </section>
        <section className={panel}>
          <h2 className="font-bold text-base">결재선</h2>
          <p className="text-slate-600">
            위원장을 선택하세요. 협의가 모두 끝나면 지정한 순서대로 결재합니다.
          </p>
          <input
            type="search" aria-label="결재 문서 검색"
            className={input}
            placeholder="위원장 이름 또는 아이디 검색"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          {!users.length && (
            <p className="text-amber-800">목록이 비어 있으면 관리자에게 위원장 임명을 요청하세요.</p>
          )}
          {roleKeys.map((role) => (
            <div key={role} className="space-y-2">
              <label className="block font-semibold">
                {{ CONSULT: "협의자 · 동시", APPROVE: "결재자 · 순차 (필수)", RECEIVE: "수신·열람자" }[role]}
                <select
                  className={input + " font-normal mt-1"}
                  value=""
                  onChange={(e) => setLine({ ...line, [role]: [...line[role], Number(e.target.value)] })}
                >
                  <option value="" disabled>
                    위원장 선택
                  </option>
                  {users
                    .filter(
                      (m) =>
                        !line[role].includes(m.id) &&
                        (m.name + " " + m.username).toLowerCase().includes(filter.toLowerCase()),
                    )
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.username})
                      </option>
                    ))}
                </select>
              </label>
              {line[role].map((id, i) => (
                <div key={id} className="flex gap-2 items-center rounded-lg bg-indigo-50 px-3 py-2">
                  <span className="mr-auto break-all">
                    {i + 1}. {users.find((u) => u.id === id)?.name || "다시 선택 필요"}
                  </span>
                  {role === "APPROVE" && (
                    <>
                      <button
                        type="button"
                        aria-label="앞 순서로"
                        disabled={!i}
                        onClick={() => order(role, i, -1)}
                        className="disabled:opacity-25"
                      >
                        <ArrowUp size={18} />
                      </button>
                      <button
                        type="button"
                        aria-label="뒤 순서로"
                        disabled={i === line[role].length - 1}
                        onClick={() => order(role, i, 1)}
                        className="disabled:opacity-25"
                      >
                        <ArrowDown size={18} />
                      </button>
                    </>
                  )}
                  <button type="button" aria-label="결재선에서 제거" onClick={() => order(role, i, 0)}>
                    <X size={18} />
                  </button>
                </div>
              ))}
            </div>
          ))}
        </section>
        <section className={panel}>
          <label className="block font-semibold">
            첨부파일 · 파일당 최대 5MB
            <input
              className={input + " font-normal mt-2 file:mr-3 file:font-semibold file:text-indigo-700"}
              type="file"
              multiple
              onChange={(e) => {
                const added = Array.from(e.target.files || []);
                e.target.value = "";
                if (added.some((f) => f.size > 5242880)) {
                  setError("파일당 5MB 이하만 첨부할 수 있습니다.");
                  return;
                }
                setFiles([...files, ...added]);
                setError("");
              }}
            />
          </label>
          {doc?.files.map((f) => (
            <div key={f.id} className="flex items-center gap-3">
              <span className={"mr-auto break-all " + (remove.includes(f.id) ? "line-through" : "")}>
                {f.name} · {sizeText(f.size)}
              </span>
              <button
                type="button"
                className={button}
                onClick={() =>
                  setRemove(remove.includes(f.id) ? remove.filter((id) => id !== f.id) : [...remove, f.id])
                }
              >
                {remove.includes(f.id) ? "삭제 취소" : "삭제"}
              </button>
            </div>
          ))}
          {files.map((f, i) => (
            <div className="flex gap-3 items-center" key={i}>
              <span className="mr-auto break-all">
                {f.name} · {sizeText(f.size)}
              </span>
              <button type="button" className={button} onClick={() => setFiles(files.filter((x) => x !== f))}>
                제거
              </button>
            </div>
          ))}
        </section>
        <Banner message={error} />
        {busy && (
          <p role="status" className="text-indigo-700">
            {busy}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button className={button} value="draft">
            임시 저장
          </button>
          <button className={primary} value="submit">
            {doc ? "재상신" : "결재 상신"}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

const actions: Record<string, string> = {
  submit: "상신",
  draft: "임시 저장",
  withdraw: "회수",
  approve: "승인",
  reject: "반려",
};
const decisions: Record<string, string> = {
  PENDING: "대기",
  APPROVED: "승인",
  REJECTED: "반려",
  READ: "열람",
};
export function DocumentPage({ id, edit }: { id: number; edit: boolean }) {
  const [doc, setDoc] = useState<Detail>();
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void api<Detail>("detail", { id })
      .then(setDoc)
      .catch((e) => setError(errorText(e)));
  }, [id]);
  if (!doc) return error ? <Banner message={error} /> : <p>문서를 불러오는 중…</p>;
  if (edit) return <Editor doc={doc} />;
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  function act(op: string) {
    if (op === "reject" && !comment.trim()) {
      setError("반려 사유를 입력하세요.");
      return;
    }
    if (op === "withdraw" && !confirm("회수하면 결재선의 처리가 초기화됩니다. 문서를 회수할까요?")) return;
    void run(async () => {
      await api(op, { id, rev: doc!.rev, comment });
      setDoc(await api<Detail>("detail", { id }));
      setComment("");
    });
  }
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-4">
      <Header title={"문서 #" + id}>
        <Tag value={doc.status} />
        <a href={base + "docs/"} className={button}>
          문서함
        </a>
      </Header>
      <section className={panel + " break-words"}>
        <h2 className="text-lg font-bold">{doc.title}</h2>
        <p className="text-slate-500">
          {doc.created_by} · {formatDate(doc.created_at)}
        </p>
        <p className="min-h-20 whitespace-pre-wrap border-t border-slate-200 pt-4 leading-7">{doc.content}</p>
        {doc.files.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="mr-auto">첨부파일 {doc.files.length}개</strong>
              <button className={button} onClick={() => void run(() => downloadAll(doc))}>
                <Download size={15} />
                전체 ZIP 다운로드
              </button>
            </div>
            {doc.files.map((f) => (
              <button
                key={f.id}
                className="block text-left text-indigo-700 underline break-all"
                onClick={() => void run(() => download(f))}
              >
                {f.name} · {sizeText(f.size)}
              </button>
            ))}
          </div>
        )}
      </section>
      <section className={panel}>
        <h2 className="font-bold text-base">결재선</h2>
        {doc.lines.map((l) => (
          <div className="border-l-2 border-indigo-200 pl-3" key={l.id}>
            <p className="flex flex-wrap gap-2">
              <strong className="mr-auto">
                {l.order}. {roles[l.role]} · {l.name}
              </strong>
              <span className={l.active ? "text-indigo-700 font-semibold" : "text-slate-500"}>
                {l.active ? "처리 차례" : decisions[l.decision]}
              </span>
              {l.acted_at && <small>{formatDate(l.acted_at)}</small>}
            </p>
            {l.comment && <p className="whitespace-pre-wrap break-words">{l.comment}</p>}
          </div>
        ))}
        {doc.pending && (
          <label className="block">
            처리 의견 (반려 시 필수)
            <textarea
              className={input}
              maxLength={300}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
          </label>
        )}
        <Banner message={error} />
        <div className="flex flex-wrap gap-2">
          {doc.pending && (
            <>
              <button className={primary} onClick={() => act("approve")}>
                {doc.lines.some((l) => l.active && l.role === "CONSULT") ? "협의 완료" : "승인"}
              </button>
              <button className={button + " text-red-700"} onClick={() => act("reject")}>
                반려
              </button>
            </>
          )}
          {doc.owner && ["IN_PROGRESS", "SUBMITTED", "REJECTED"].includes(doc.status) && (
            <button className={button} onClick={() => act("withdraw")}>
              회수
            </button>
          )}
          {doc.owner && doc.status === "DRAFT" && (
            <a className={primary} href={base + id + "/redraft/edit/"}>
              수정 및 재상신
            </a>
          )}
        </div>
      </section>
      <section className={panel}>
        <h2 className="font-bold">처리 이력</h2>
        {doc.history.map((h, i) => (
          <div className="break-words" key={i}>
            {h.name} · {actions[h.action]} <small>{formatDate(h.stamp)}</small>
            {h.note && <p>{h.note}</p>}
          </div>
        ))}
      </section>
    </fieldset>
  );
}
