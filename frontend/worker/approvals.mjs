const reply = (data, status = 200) => Response.json(data, {
  status, headers: { "Cache-Control": "private, no-store" },
});
const fail = (detail, status = 400) => reply({ detail }, status);

export function pending({ status, line, decisions }) {
  if (status !== "IN_PROGRESS") return [];
  const acted = new Set(decisions.map(d => d.actor));
  const consultants = line.consultants.filter(id => !acted.has(id));
  return consultants.length ? consultants : line.approvers.filter(id => !acted.has(id)).slice(0, 1);
}

export function canRead(doc, actor) {
  return doc.author === actor || doc.line.consultants.includes(actor) ||
    doc.line.approvers.includes(actor) || (doc.status === "COMPLETED" && doc.line.receivers.includes(actor));
}

export function validatedDraft(data) {
  const { consultants, approvers, receivers, request_id } = data;
  if (typeof request_id !== "string" || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(request_id)) return;
  if (![consultants, approvers, receivers].every(Array.isArray)) return;
  const ids = [...consultants, ...approvers, ...receivers];
  if (!consultants.length && !approvers.length) return;
  if (ids.length > 20 || new Set(ids).size !== ids.length ||
      !ids.every(id => Number.isInteger(id) && id > 0 && id <= 2147483647)) return;
  const title = typeof data.title === "string" && data.title.trim();
  const body = typeof data.body === "string" && data.body.trim();
  if (!title || !body || title.length > 160 || body.length > 4000) return;
  return { title, body, ids, line: { consultants, approvers, receivers }, request_id };
}

export function decide(doc, actor, action, comment) {
  if (!pending(doc).includes(actor) || !["approve", "reject"].includes(action)) return;
  if (typeof comment !== "string" || comment.length > 500 || (action === "reject" && !comment.trim())) return;
  const decisions = [...doc.decisions, { actor, action, comment: comment.trim(), time: new Date().toISOString() }];
  const status = action === "reject" ? "REJECTED" :
    pending({ ...doc, decisions }).length ? "IN_PROGRESS" : "COMPLETED";
  return { decisions, status };
}

export async function approvals(sql, user, path, data) {
  const [member] = await sql`SELECT id FROM studio_pilot.reviewers WHERE identity_hash=${user}`;
  let actor = member?.id;
  if (path === "board/" && data.register === true) {
    if (!actor) {
      const [created] = await sql`INSERT INTO studio_pilot.reviewers(identity_hash) VALUES (${user})
        ON CONFLICT(identity_hash) DO UPDATE SET last_seen=now() RETURNING id`;
      actor = created.id;
    } else {
      await sql`UPDATE studio_pilot.reviewers SET last_seen=now() WHERE id=${actor}
        AND last_seen < now()-interval '1 hour'`;
    }
  }
  if (path === "board/") {
    if (!actor) return reply({ actor: null, members: [], documents: [] });
    const [members, docs] = await sql.transaction([
      sql`SELECT id FROM studio_pilot.reviewers WHERE last_seen>now()-interval '7 days'
        ORDER BY last_seen DESC LIMIT 100`,
      sql`SELECT id,author,title,body,line,decisions,status,created_at,updated_at
        FROM studio_pilot.approvals WHERE author=${actor}
        OR line->'consultants' @> ${JSON.stringify([actor])}::jsonb
        OR line->'approvers' @> ${JSON.stringify([actor])}::jsonb
        OR (status='COMPLETED' AND line->'receivers' @> ${JSON.stringify([actor])}::jsonb)
        ORDER BY (status='IN_PROGRESS') DESC, updated_at DESC LIMIT 150`,
    ]);
    return reply({ actor, members: [actor, ...members.map(m => m.id).filter(id => id !== actor)],
      documents: docs.filter(d => canRead(d, actor)).map(d => ({ ...d, pending: pending(d) })) });
  }
  if (!actor) return fail("전자결재 화면을 다시 열어 주세요.", 403);
  if (path === "submit/") {
    const draft = validatedDraft(data);
    if (!draft) return fail("제목, 본문, 결재선을 확인하세요. 한 사람은 한 역할만 지정할 수 있습니다.");
    const { title, body, line, ids, request_id } = draft;
    const [count] = await sql`SELECT count(*)::int AS n FROM studio_pilot.reviewers
      WHERE id=ANY(${ids}::int[])`;
    if (count.n !== ids.length) return fail("등록되지 않은 참여자가 있습니다.");
    const [inserted] = await sql`INSERT INTO studio_pilot.approvals(author,request_id,title,body,line)
      VALUES (${actor},${request_id},${title},${body},${JSON.stringify(line)}::jsonb)
      ON CONFLICT(author,request_id) DO NOTHING RETURNING id`;
    if (inserted) return reply(inserted, 201);
    const [prior] = await sql`SELECT id FROM studio_pilot.approvals WHERE author=${actor} AND request_id=${request_id}
      AND title=${title} AND body=${body} AND line=${JSON.stringify(line)}::jsonb`;
    return prior ? reply(prior) : fail("이미 상신한 문서입니다. 기안함을 확인하세요.", 409);
  }
  const match = /^(\d{1,9})\/decision\/$/.exec(path);
  if (!match) return fail("요청을 찾을 수 없습니다.", 404);
  const id = Number(match[1]);
  // Compare-and-swap allows concurrent consultants without losing earlier decisions.
  for (let retry = 0; retry < 3; retry++) {
    const [doc] = await sql`SELECT line,decisions,status FROM studio_pilot.approvals WHERE id=${id}`;
    const next = doc && decide(doc, actor, data.action, data.comment);
    if (!next) return fail("현재 처리할 수 없습니다. 결재 순서와 반려 사유를 확인하세요.", 409);
    const [changed] = await sql`UPDATE studio_pilot.approvals SET status=${next.status},
      decisions=${JSON.stringify(next.decisions)}::jsonb,updated_at=now()
      WHERE id=${id} AND status='IN_PROGRESS' AND jsonb_array_length(decisions)=${doc.decisions.length}
      RETURNING id,status`;
    if (changed) return reply(changed);
  }
  return fail("다른 참여자가 처리 중입니다. 새로고침 후 다시 시도하세요.", 409);
}
