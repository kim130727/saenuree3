import { neon } from "@neondatabase/serverless";
import { approvals } from "./approvals.mjs";
import { gateway } from "./ea/gateway.mjs";

const prefix = "/api/devstudio/";
const approvalPrefix = "/api/approval-pilot/";
const respond = (data, status = 200) => Response.json(data, {
  status, headers: { "Cache-Control": "private, no-store" },
});
const fail = (detail, status = 400) => respond({ detail }, status);
const conflict = () => fail("이미 예약됐거나 업무 상태가 변경됐습니다. 목록을 새로고침하세요.", 409);

export function specification(data) {
  const spec = {};
  for (const key of ["title", "objective", "allowed_paths", "acceptance"]) {
    const value = data[key];
    if (typeof value !== "string" || !value.trim() || value.length > (key === "title" ? 120 : 2000)) return;
    spec[key] = value.trim();
  }
  for (const path of spec.allowed_paths.split(/\r?\n/)) {
    if (!/^(frontend\/(src|tests)|backend\/(workspace|devstudio)|docs)\/[\p{L}\d_./*-]+$/u.test(path)
      || path.includes("..") || path.includes("/.") || path.includes("//")) return;
  }
  if (![1, 2, 3].includes(data.priority) || !["frontend-build", "backend-tests"].includes(data.check_id)) return;
  return { ...spec, priority: data.priority, check_id: data.check_id };
}

export function present(row, user) {
  const status = row.pr_url ? "SUBMITTED" : row.active ? "RESERVED" : "OPEN";
  const task = { ...row.spec, id: row.id, revision: row.revision, status, owned: row.creator === user };
  if (status !== "OPEN") {
    task.run = {
      id: row.run_id, mine: row.participant === user,
      participant: "체험 " + row.participant.slice(0, 6), provider: row.provider,
      base_sha: row.base_sha, expires_at: row.expires_at, pr_url: row.pr_url || "",
    };
  }
  return task;
}

async function mainSha(env) {
  // Pin public test runs to the main snapshot verified at deploy time.
  if (/^[a-f0-9]{40}$/.test(env.STUDIO_MAIN_SHA)) return env.STUDIO_MAIN_SHA;
  const res = await fetch("https://api.github.com/repos/kim130727/saenuree3/commits/main", {
    headers: { Accept: "application/vnd.github.sha", "User-Agent": "saenuree3-studio" },
    signal: AbortSignal.timeout(6000),
  });
  const sha = res.ok ? (await res.text()).trim() : "";
  return /^[a-f0-9]{40}$/.test(sha) ? sha : null;
}

async function handle(request, env, path, approval) {
  const key = request.headers.get(approval ? "X-Approval-Client" : "X-Studio-Client") || "";
  if (!/^[0-9a-f-]{36}$/.test(key)) return fail("체험 브라우저를 확인할 수 없습니다.", 401);
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) return fail("허용되지 않은 출처입니다.", 403);
  const method = request.method;
  if (method !== "GET" && !origin) return fail("출처가 필요합니다.", 403);
  const limit = await env.STUDIO_LIMIT.limit({ key: request.headers.get("CF-Connecting-IP") || "local" });
  if (!limit.success) return fail("요청이 많습니다. 잠시 후 다시 시도하세요.", 429);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const user = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
  const sql = neon(env.STUDIO_DATABASE_URL);
  if (approval && method !== "POST") return fail("지원하지 않는 요청입니다.", 405);
  if (!approval && method === "GET" && path === "tasks/") {
    const rows = await sql`SELECT *, expires_at > now() AS active FROM studio_pilot.tasks
      WHERE slot IS NOT NULL ORDER BY spec->>'priority', id DESC`;
    return respond({ admin: true, pilot: true, participant: user.slice(0, 6), tasks: rows.map(r => present(r, user)) });
  }

  if (Number(request.headers.get("Content-Length")) > 32000) return fail("입력 내용이 너무 깁니다.", 413);
  const body = await request.text();
  let data;
  try { data = JSON.parse(body || "{}"); } catch { return fail("입력 형식을 확인하세요."); }
  if (!data || typeof data !== "object" || body.length > 32000) return fail("입력 형식을 확인하세요.");
  if (approval) return approvals(sql, user, path, data);
  const spec = specification(data);
  const invalid = () => fail("업무 내용과 허용 경로, 검사 및 우선순위를 확인하세요.");
  if (path === "tasks/" && method === "POST") {
    if (!spec) return invalid();
    const rows = await sql`INSERT INTO studio_pilot.tasks (creator, spec, slot)
      SELECT ${user}, ${JSON.stringify(spec)}::jsonb, n FROM generate_series(1,60) AS n
      WHERE NOT EXISTS (SELECT 1 FROM studio_pilot.tasks WHERE slot=n)
      ORDER BY n LIMIT 1 ON CONFLICT DO NOTHING RETURNING id`;
    return rows.length ? respond(rows[0], 201) : fail("최대 60건입니다. 완료한 업무를 정리하거나 다시 시도하세요.", 409);
  }

  const task = /^tasks\/([1-9]\d{0,8})\/(claim\/)?$/.exec(path);
  if (task) {
    const id = Number(task[1]);
    const rev = data.revision;
    if (!Number.isSafeInteger(rev) || rev < 1 || rev > 2147483647) return invalid();
    let rows;
    if (task[2] && method === "POST") {
      if (!["Codex", "Antigravity", "Claude Code"].includes(data.provider)) return invalid();
      const sha = await mainSha(env);
      if (!sha) return fail("GitHub main 커밋을 확인하지 못했습니다. 잠시 후 다시 시도하세요.", 503);
      // Release stale reservations and claim atomically. Competing updates recheck the WHERE clause.
      [, rows] = await sql.transaction([
        sql`UPDATE studio_pilot.tasks SET participant=NULL, run_id=NULL, expires_at=NULL,
            provider=NULL, base_sha=NULL WHERE expires_at <= now() AND pr_url IS NULL AND slot IS NOT NULL`,
        sql`UPDATE studio_pilot.tasks SET participant=${user}, provider=${data.provider},
            run_id=nextval('studio_pilot.run_ids'), expires_at=now()+interval '2 hours', base_sha=${sha}
            WHERE id=${id} AND revision=${rev} AND slot IS NOT NULL AND participant IS NULL RETURNING run_id AS id`,
      ]);
    } else if (!task[2] && method === "PUT") {
      if (!spec) return invalid();
      rows = await sql`UPDATE studio_pilot.tasks SET spec=${JSON.stringify(spec)}::jsonb, revision=revision+1
        WHERE id=${id} AND creator=${user} AND revision=${rev} AND slot IS NOT NULL
        AND pr_url IS NULL AND (participant IS NULL OR expires_at<=now()) RETURNING id`;
    } else if (!task[2] && method === "DELETE") {
      rows = await sql`UPDATE studio_pilot.tasks SET slot=NULL WHERE id=${id} AND creator=${user}
        AND revision=${rev} AND slot IS NOT NULL
        AND (participant IS NULL OR expires_at<=now() OR pr_url IS NOT NULL) RETURNING id`;
    } else return fail("지원하지 않는 요청입니다.", 405);
    return rows.length ? respond(rows[0]) : conflict();
  }

  const run = /^runs\/([1-9]\d{0,8})\/(extend|cancel|submit)\/$/.exec(path);
  if (!run || method !== "POST") return fail("요청을 찾을 수 없습니다.", 404);
  const id = Number(run[1]);
  const action = run[2];
  const url = data.pr_url;
  if (action === "submit" && (typeof url !== "string" ||
      !/^https:\/\/github\.com\/kim130727\/saenuree3\/pull\/[1-9]\d{0,9}$/.test(url))) {
    return fail("saenuree3 저장소의 GitHub PR 주소를 입력하세요.");
  }
  const change = action === "submit" ? sql`pr_url=${url}` : action === "extend"
    ? sql`expires_at=now()+interval '2 hours'`
    : sql`participant=NULL, run_id=NULL, expires_at=NULL, base_sha=NULL, provider=NULL`;
  const rows = await sql`UPDATE studio_pilot.tasks SET ${change}
    WHERE run_id=${id} AND participant=${user} AND pr_url IS NULL AND expires_at>now()
    AND slot IS NOT NULL RETURNING id`;
  return rows.length ? respond(rows[0]) : conflict();
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path.startsWith("/api/eapproval/")) return gateway(request, env);
    const approval = path.startsWith(approvalPrefix);
    if (!approval && !path.startsWith(prefix)) return env.ASSETS.fetch(request);
    try {
      return await handle(request, env, path.slice(approval ? approvalPrefix.length : prefix.length), approval);
    } catch (err) {
      if (!approval && err.code === "23505") return fail("이미 예약한 업무가 있습니다.", 409);
      return fail("체험 서버에 연결할 수 없습니다. 잠시 후 다시 시도하세요.", 503);
    }
  },
};
