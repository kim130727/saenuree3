import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
import worker from "../worker/static.mjs";

const request = (path, options) => new Request("https://test.invalid" + path, options);
const assets = { ASSETS: { fetch: () => new Response("homepage", { headers: { "content-type": "text/html" } }) } };

test("retired routes never forward credentials or serve SPA data", async (t) => {
  const network = t.mock.method(globalThis, "fetch", () => assert.fail("unexpected network"));
  for (const path of ["/api", "/api/v1/auth/login/", "/api/eapproval/", "/accounts/login/",
    "/approvals/", "/media/private", "/admin/", "/static/file.js"]) {
    for (const method of ["GET", "POST", "PUT", "DELETE"]) {
      const result = await worker.fetch(request(path, { method }), {});
      assert.equal(result.status, 410);
      assert.equal(result.headers.get("cache-control"), "no-store");
    }
  }
  assert.equal(network.mock.callCount(), 0);
});

test("login and signup bookmarks use local forms and ignore redirect targets", async () => {
  const result = await worker.fetch(request("/accounts/login/?next=/admin", { headers: { accept: "text/html" } }), {});
  assert.equal(result.status, 303);
  assert.equal(result.headers.get("location"), "/#login");
  const signup = await worker.fetch(request("/accounts/signup/", { headers: { accept: "text/html" } }), {});
  assert.equal(signup.headers.get("location"), "/#signup");
});

test("only static reads are allowed and missing chunks never become HTML", async () => {
  assert.equal((await worker.fetch(request("/assets/missing.js"), assets)).status, 404);
  assert.equal((await worker.fetch(request("/", { method: "POST" }), {})).status, 405);
  assert.equal(await (await worker.fetch(request("/"), assets)).text(), "homepage");
});

test("disabled workspace operations fail locally and never report a save", async (t) => {
  const network = t.mock.method(globalThis, "fetch", () => assert.fail("unexpected network"));
  const source = await readFile(new URL("../src/api/client.ts", import.meta.url), "utf8");
  const js = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022}}).outputText;
  const { workspaceApi: api } = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
  for (const call of [() => api.me(), () => api.login("demo","demo"), () => api.saveDocumentBytes(1,new Uint8Array()),
    () => api.uploadDocument({}), () => api.approvalsSummary(), () => api.actOnApproval(1, "approve", "")]) {
    await assert.rejects(call, /\uc911\ub2e8/);
  }
  assert.equal(network.mock.callCount(), 0);
});
