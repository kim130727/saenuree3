import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../src/devstudio/task.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
});
const { providers, promptFor } = await import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));
const run = { id: 9, mine: true, base_sha: "a".repeat(40), expires_at: new Date(Date.now() + 60000).toISOString() };
const task = { id: 2, title: "일정", status: "RESERVED", objective: "목표", allowed_paths: "frontend/src/App.tsx",
  acceptance: "360px", check_id: "frontend-build", run };

test("guided exports pin the reservation, scope and verification instructions", () => {
  assert.deepEqual(providers, ["Codex", "Antigravity", "Claude Code"]);
  for (const provider of providers) {
    const prompt = promptFor({ ...task, run: { ...run, provider } });
    for (const text of [provider, "guided", run.base_sha, "task/CH-2/run-9", task.allowed_paths,
      task.acceptance, "npm run build", "AGENTS.md", "backend/approvals/**"]) {
      assert.ok(prompt.includes(text));
    }
  }
});

test("only a current reservation owned by the participant can export", () => {
  for (const change of [{ status: "SUBMITTED" }, { run: undefined }, { run: { ...run, mine: false } },
    { run: { ...run, expires_at: "2020-01-01" } }, { run: { ...run, expires_at: "invalid" } }]) {
    assert.equal(promptFor({ ...task, ...change }), "");
  }
});
