import test from "node:test";
import assert from "node:assert/strict";
import worker, { specification, present } from "../worker/index.mjs";

const valid = { title: "일정", objective: "정렬", allowed_paths: "frontend/src/App.tsx",
  acceptance: "360px", priority: 2, check_id: "frontend-build" };

test("pilot validates public inputs and never accepts ownership from the form", () => {
  assert.deepEqual(specification({ ...valid, creator: "injected", pr_url: "x" }), valid);
  for (const path of ["docs/../.env", ".github/actions", "backend/accounts/**", "docs//x"]) {
    assert.equal(specification({ ...valid, allowed_paths: path }), undefined);
  }
  assert.equal(specification({ ...valid, check_id: "shell" }), undefined);
});

test("pilot exposes aliases and ownership, expires reservations and keeps submissions", () => {
  const row = { id: 1, spec: valid, creator: "creator", participant: "123456private", active: true };
  const mine = present(row, row.participant);
  assert.equal(mine.run.mine, true);
  assert.equal(mine.owned, false);
  const other = present(row, row.creator);
  assert.equal(other.owned, true);
  assert.equal(other.run.mine, false);
  assert.ok(!JSON.stringify(other).includes("private"));
  assert.equal(present({ ...row, active: false }, "x").status, "OPEN");
  assert.equal(present({ ...row, active: false, pr_url: "link" }, "x").status, "SUBMITTED");
});

test("cross-origin writes and missing browser identifiers are rejected before DB access", async () => {
  const uri = "https://example.org/api/devstudio/tasks/";
  assert.equal((await worker.fetch(new Request(uri), {})).status, 401);
  const headers = { "X-Studio-Client": crypto.randomUUID(), Origin: "https://other.example" };
  assert.equal((await worker.fetch(new Request(uri, { method: "POST", headers }), {})).status, 403);
});
