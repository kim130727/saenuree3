import { neon } from "@neondatabase/serverless";

const okText = (v, limit, required = false) =>
  typeof v === "string" && v.length <= limit && !v.includes("\0") && (!required || !!v.trim());
const id = (x) => Number.isSafeInteger(x) && x > 0 && x <= 2147483647;
const uuid = (x) => typeof x === "string" && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
const validMail = (v) => okText(v, 254) && (!v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v));

export function validate(op, p) {
  if (!p || Array.isArray(p) || typeof p !== "object") return false;
  if (["login", "signup", "password"].includes(op)) {
    if (!okText(p.password, 256, true)) return false;
    if (op !== "login" && (p.password.length < 10 || /^\d+$/.test(p.password))) return false;
    if (op === "password") return okText(p.old, 256, true);
    if (!okText(p.username, 150, true) || !/^[\p{L}\p{N}_.@+-]+$/u.test(p.username)) return false;
    return op === "login" || (okText(p.full_name, 150, true) && validMail(p.email));
  }
  if (op === "profile")
    return (
      okText(p.full_name, 150) &&
      okText(p.phone, 20) &&
      validMail(p.email) &&
      okText(p.leader_status, 100) &&
      ["pungsam_cho", "pungsam_first", "pungsam_gi", "leader_course"].every(
        (k) => ["", "ING", "DONE", "GRAD"].includes(p[k]) && okText(p[k + "_date"], 50),
      )
    );
  if (op === "group") return id(p.id) && typeof p.appoint === "boolean";
  if (op === "detail") return id(p.id);
  if (op === "upload")
    return (
      okText(p.name, 230, true) &&
      !/[\\/\x00-\x1f]/.test(p.name) &&
      ![".", ".."].includes(p.name) &&
      Number.isInteger(p.size) &&
      p.size >= 0 &&
      p.size <= 5242880
    );
  if (op === "part" || op === "download")
    return (
      Number.isInteger(p.part) &&
      p.part >= 0 &&
      p.part < 14 &&
      (op === "download" ? id(p.id) : uuid(p.upload) && okText(p.payload, 524288, true))
    );
  if (["withdraw", "approve", "reject"].includes(op))
    return id(p.id) && Number.isSafeInteger(p.rev) && okText(p.comment, 300, op === "reject");
  if (["draft", "submit"].includes(op)) {
    return (
      uuid(p.request_id) &&
      (p.id == null || (id(p.id) && Number.isSafeInteger(p.rev))) &&
      okText(p.title, 200, true) &&
      okText(p.content, 50000) &&
      ["CONSULT", "APPROVE", "RECEIVE", "remove"].every(
        (k) => Array.isArray(p[k]) && p[k].every(id) && new Set(p[k]).size === p[k].length,
      ) &&
      (op === "draft" || p.APPROVE.length > 0) &&
      Array.isArray(p.uploads) &&
      p.uploads.every(uuid)
    );
  }
  return ["me", "list", "members", "logout"].includes(op);
}

async function sha(value) {
  const out = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(out), (n) => n.toString(16).padStart(2, "0")).join("");
}
function response(body, status = 200, cookie) {
  const headers = new Headers({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
  if (cookie !== undefined)
    headers.set(
      "Set-Cookie",
      "__Host-ea=" + cookie + "; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=" + (cookie ? 28800 : 0),
    );
  return Response.json(body, { status, headers });
}

export async function gateway(request, env) {
  const url = new URL(request.url);
  const op = url.pathname.slice("/api/eapproval/".length);
  if (
    request.method !== "POST" ||
    request.headers.get("Origin") !== url.origin ||
    !request.headers.get("Content-Type")?.startsWith("application/json")
  )
    return response({ error: "잘못된 요청입니다." }, 403);
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  const auth = ["signup", "login", "password"].includes(op);
  const limiter = auth ? env.EA_AUTH : env.EA_LIMIT;
  if (!(await limiter.limit({ key: ip })).success)
    return response({ error: "요청이 많습니다. 잠시 후 다시 시도하세요." }, 429);
  const max = op === "part" ? 540000 : 220000;
  if (Number(request.headers.get("Content-Length")) > max)
    return response({ error: "입력 용량을 초과했습니다." }, 413);
  const text = await request.text();
  let p;
  try {
    if (text.length <= max) p = JSON.parse(text);
  } catch {
    /* validation below */
  }
  if (!validate(op, p))
    return response(
      { error: "입력 항목과 길이를 확인하세요. 새 비밀번호는 문자 포함 10자 이상입니다." },
      400,
    );
  const token = request.headers.get("Cookie")?.match(/(?:^|;\s*)__Host-ea=([a-f0-9-]{72})(?:;|$)/)?.[1];
  if (!token && !["signup", "login", "logout"].includes(op))
    return response({ error: "로그인해 주세요." }, 401);
  const fresh = auth ? crypto.randomUUID() + crypto.randomUUID() : "";
  if (auth) {
    p.hash = await sha(p.password);
    if (op === "password") p.previous = await sha(p.old);
    delete p.old;
    delete p.password;
  }
  try {
    const sql = neon(env.EA_DATABASE_URL);
    const [{ result }] =
      await sql`SELECT ea.run(${await sha(token || "")},${op},${JSON.stringify(p)}::jsonb,${await sha(fresh)}) AS result`;
    if (result.error) return response(result, result.status || 400);
    return response(result, 200, auth ? fresh : op === "logout" ? "" : undefined);
  } catch (e) {
    const messages = {
      23505: "이미 사용 중인 아이디입니다.",
      42501: "권한이 없습니다.",
      P0002: "대상을 찾을 수 없습니다.",
      P1001: "활성 위원장만 결재선에 지정할 수 있습니다.",
      P1002: "첨부 전송이 끝나지 않았습니다.",
    };
    return response(
      { error: messages[e.code] || "처리하지 못했습니다. 잠시 후 다시 시도하세요." },
      e.code === "42501" ? 403 : e.code === "P0002" ? 404 : messages[e.code] ? 400 : 503,
    );
  }
}
