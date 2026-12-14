import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

// These modules have only type imports. Run them on Node 20 without a browser or WASM.
async function load(name) {
  const source = await readFile(new URL("../src/adapters/office/" + name + ".ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  });
  return import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));
}

const { createBetterOfficeCommandAdapter: adapter } = await load("commandAdapter");
const { officeCommands } = await load("ribbonCommands");

test("disabled, missing and refused commands never report success", async () => {
  assert.equal(await adapter("betteroffice-docx", null).undo(), false);
  const calls = [];
  const api = adapter("betteroffice-xlsx", {
    getState(id) {
      if (id === "unknown") throw Error();
      return { enabled: id !== "undo" };
    },
    execute(id) { calls.push(id); return { ok: false }; },
  });
  assert.equal(await api.undo(), false);
  assert.equal(await api.execute("unknown"), false);
  assert.equal(await api.redo(), false);
  assert.deepEqual(calls, ["redo"]);
});

test("state and execution use the same payload, subscriptions detach", async () => {
  const payload = { scale: 1.25 };
  let subscribed = false;
  const api = adapter("betteroffice-pptx", {
    subscribe() { subscribed = true; return () => { subscribed = false; }; },
    getState(id, args) { return { enabled: args === payload, active: id === "zoom" }; },
    execute(id, args) { return { ok: id === "zoom" && args === payload }; },
  });
  const detach = api.subscribe(() => {});
  assert.equal(subscribed, true);
  detach();
  assert.equal(subscribed, false);
  assert.equal(api.getCommandState("zoom", payload).active, true);
  assert.equal(await api.execute("zoom", payload), true);
});

test("search results have distinct labels and only viewing commands are available to readers", () => {
  const safe = new Set(["copy", "zoom", "find", "findReplace", "tableGridlines", "print", "commentsSidebar",
    "reviewPrevious", "reviewNext", "exportPng", "proposalsPanel"]);
  for (const groups of Object.values(officeCommands)) {
    const actions = Object.values(groups).flat();
    assert.equal(new Set(actions.map(([label]) => label)).size, actions.length);
    for (const [, id, , view] of actions) assert.equal(Boolean(view), safe.has(id));
  }
});
