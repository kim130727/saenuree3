import test from "node:test";
import assert from "node:assert/strict";
import { canRead, decide, pending, validatedDraft } from "../worker/approvals.mjs";

const line = { consultants: [2, 3], approvers: [4, 5], receivers: [6] };
const doc = { author: 1, line, decisions: [], status: "IN_PROGRESS" };
const approve = (current, actor) => ({ ...current, ...decide(current, actor, "approve", "확인") });

test("approval pilot accepts text and unique participants, ignores client status and author", () => {
  const data = { ...line, title: " 회의 ", body: "요청", request_id: crypto.randomUUID(), author: 77, status: "COMPLETED" };
  const clean = validatedDraft(data);
  assert.equal(clean.title, "회의");
  assert.equal(clean.author, undefined);
  assert.equal(clean.status, undefined);
  for (const invalid of [{ body: " " }, { consultants: [5] }, { receivers: [6, 6] },
    { approvers: [], consultants: [] }, { approvers: ["3"] }, { title: "x".repeat(161) }]) {
    assert.equal(validatedDraft({ ...data, ...invalid }), undefined);
  }
});

test("parallel consultation, sequential approval and delayed receiver visibility", () => {
  assert.deepEqual(pending(doc), [2, 3]);
  assert.ok(!canRead(doc, 6) && !canRead(doc, 8));
  assert.ok(canRead(doc, 1) && canRead(doc, 5));
  const one = approve(doc, 3);
  assert.deepEqual(pending(one), [2]);
  assert.equal(decide(one, 4, "approve", ""), undefined);
  const two = approve(one, 2);
  assert.deepEqual(pending(two), [4]);
  assert.equal(decide(two, 5, "approve", ""), undefined);
  const three = approve(two, 4);
  assert.equal(decide(three, 4, "approve", ""), undefined);
  const done = approve(three, 5);
  assert.deepEqual(done.decisions.map(d => d.actor), [3, 2, 4, 5]);
  assert.equal(done.status, "COMPLETED");
  assert.ok(canRead(done, 6));
  assert.ok(!canRead(done, 9));
  assert.deepEqual(pending(done), []);
});

test("rejection requires a reason, stops the line, and remains hidden from receivers", () => {
  assert.equal(decide(doc, 2, "reject", " "), undefined);
  const rejected = { ...doc, ...decide(doc, 2, "reject", "수정 필요") };
  assert.equal(rejected.status, "REJECTED");
  assert.equal(rejected.decisions[0].comment, "수정 필요");
  assert.ok(!canRead(rejected, 6));
  assert.equal(decide(rejected, 3, "approve", ""), undefined);
});

test("one-browser self test and consultant-only workflow", () => {
  const single = { ...doc, line: { consultants: [], approvers: [1], receivers: [] } };
  assert.equal(approve(single, 1).status, "COMPLETED");
  assert.equal(approve({ ...single, line: { ...single.line, consultants: [2], approvers: [] } }, 2).status, "COMPLETED");
});
