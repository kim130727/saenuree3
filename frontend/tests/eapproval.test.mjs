import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
import { gateway, validate } from "../worker/ea/gateway.mjs";

test("member gateway rejects foreign writes, missing sessions and oversized files", async () => {
  const req = (origin) =>
    new Request("https://example.org/api/eapproval/list", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: "{}",
    });
  const env = { EA_LIMIT: { limit: async () => ({ success: true }) } };
  assert.equal((await gateway(req("https://other.example"), env)).status, 403);
  assert.equal((await gateway(req("https://example.org"), env)).status, 401);
  assert.ok(validate("upload", { name: "파일.pdf", size: 5242880 }));
  assert.ok(!validate("upload", { name: "파일.pdf", size: 5242881 }));
  assert.ok(!validate("upload", { name: "../file", size: 1 }));
});

test("draft and resubmission validate line, attachment and revision requirements", () => {
  const data = {
    request_id: crypto.randomUUID(),
    title: "요청",
    content: "본문",
    APPROVE: [],
    CONSULT: [],
    RECEIVE: [],
    remove: [],
    uploads: [],
  };
  assert.ok(validate("draft", data));
  assert.ok(!validate("submit", data));
  assert.ok(validate("submit", { ...data, APPROVE: [3, 2] }));
  assert.ok(!validate("submit", { ...data, APPROVE: [2, 2] }));
  assert.ok(!validate("draft", { ...data, id: 2 }));
  assert.ok(!validate("reject", { id: 2, rev: 1, comment: " " }));
});

test("CSV keeps Korean text, quotes, multiline fields and escapes spreadsheet formulas", async () => {
  const source = await readFile(new URL("../src/eapproval/api.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  });
  const { csv } = await import(
    "data:text/javascript;base64," +
      Buffer.from("const location={hostname:'test'};" + outputText).toString("base64")
  );
  const rows = csv([
    {
      id: 1,
      status: "DRAFT",
      title: "=1+1",
      content: '한글,"본문"\n두 줄',
      created_by: "회원",
      current_line_order: 1,
      created_at: "2026-01-01",
      updated_at: "2026-01-02",
    },
  ]);
  assert.ok(rows.startsWith("\ufeffid,status"));
  assert.ok(rows.includes('"\'=1+1"'));
  assert.ok(rows.includes('"한글,""본문""\n두 줄"'));
});
