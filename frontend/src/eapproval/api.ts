export const hosted = location.hostname === "saenuree3.kim130727.workers.dev";
export const base = "/approvals/";
export const accounts = "/accounts/";
export const boxes = {
  docs: "내 기안 문서",
  inbox: "결재 대기",
  received: "수신·열람",
  completed: "완료",
  rejected: "반려",
};
export const roles = { CONSULT: "협의", APPROVE: "결재", RECEIVE: "수신" };
export type Role = keyof typeof roles;
export const status = {
  DRAFT: "임시",
  SUBMITTED: "상신",
  IN_PROGRESS: "진행 중",
  COMPLETED: "완료",
  REJECTED: "반려",
};
export interface Member {
  id: number;
  username: string;
  name: string;
  email?: string;
  chair: boolean;
  staff: boolean;
  superuser?: boolean;
  profile?: Record<string, string>;
}
export interface Summary {
  id: number;
  title: string;
  content: string;
  status: keyof typeof status;
  created_by: string;
  created_by_id: number;
  created_at: string;
  updated_at: string;
  current_line_order: number;
  pending: boolean;
  received: boolean;
  attached: boolean;
}
export interface Attachment {
  id: number;
  name: string;
  size: number;
}
export interface Detail extends Summary {
  rev: number;
  owner: boolean;
  files: Attachment[];
  lines: {
    id: number;
    role: Role;
    order: number;
    user_id: number;
    name: string;
    decision: string;
    active: boolean;
    comment: string;
    acted_at: string | null;
  }[];
  history: { action: string; stamp: string; name: string; note: string }[];
}

export async function api<T>(op: string, data: object = {}): Promise<T> {
  const res = await fetch("/api/eapproval/" + op, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    cache: "no-store",
  });
  if (!res.headers.get("content-type")?.includes("application/json"))
    throw Error("전자결재 서버 연결을 확인하세요.");
  const result = await res.json();
  if (!res.ok) {
    if (res.status === 401 && op !== "login" && op !== "me") location.assign(accounts + "login/");
    throw Error(result.error || "처리하지 못했습니다.");
  }
  return result;
}
export const errorText = (e: unknown) => (e instanceof Error ? e.message : "다시 시도해 주세요.");
export const formatDate = (iso: string) =>
  new Date(iso).toLocaleString("sv-SE", { timeZone: "Asia/Seoul" }).slice(0, 16);
export const sizeText = (size: number) =>
  size < 1024
    ? size + " B"
    : size < 1048576
      ? Math.ceil(size / 1024) + " KB"
      : (size / 1048576).toFixed(2) + " MB";
export function save(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

export function csv(rows: Summary[]) {
  const quote = (v: string | number) => {
    const raw = String(v);
    const value = /^\s*[=+@-]|^[\t\r\n]/.test(raw) ? "'" + raw : raw;
    return '"' + value.replaceAll('"', '""') + '"';
  };
  return (
    "\ufeffid,status,title,content,created_by,current_line_order,created_at,updated_at\r\n" +
    rows
      .map((r) =>
        [
          r.id,
          status[r.status],
          r.title,
          r.content,
          r.created_by,
          r.current_line_order,
          formatDate(r.created_at),
          formatDate(r.updated_at),
        ]
          .map(quote)
          .join(","),
      )
      .join("\r\n")
  );
}
const partSize = 393216;
export async function upload(file: File) {
  if (file.size > 5242880) throw Error(file.name + " 파일은 5MB를 초과합니다.");
  const { id } = await api<{ id: string }>("upload", { name: file.name, size: file.size });
  for (let offset = 0; offset < file.size; offset += partSize) {
    const bytes = new Uint8Array(await file.slice(offset, offset + partSize).arrayBuffer());
    let raw = "";
    for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
    await api("part", { upload: id, part: offset / partSize, payload: btoa(raw) });
  }
  return id;
}
async function read(file: Attachment) {
  const bytes = new Uint8Array(file.size);
  for (let offset = 0; offset < file.size; offset += partSize) {
    const { payload } = await api<{ payload: string }>("download", { id: file.id, part: offset / partSize });
    const raw = atob(payload);
    if (raw.length !== Math.min(partSize, file.size - offset))
      throw Error("첨부파일 크기가 일치하지 않습니다.");
    for (let i = 0; i < raw.length; i++) bytes[offset + i] = raw.charCodeAt(i);
  }
  return bytes;
}
export async function download(file: Attachment) {
  save(new Blob([await read(file)], { type: "application/octet-stream" }), file.name);
}
export async function downloadAll(doc: Detail) {
  const { default: Zip } = await import("jszip");
  const zip = new Zip();
  const taken = new Set<string>();
  for (const file of doc.files) {
    let name = file.name;
    let i = 2;
    while (taken.has(name.toLowerCase())) name = "(" + i++ + ") " + file.name;
    taken.add(name.toLowerCase());
    zip.file(name, await read(file));
  }
  save(await zip.generateAsync({ type: "blob" }), "결재-" + doc.id + ".zip");
}
