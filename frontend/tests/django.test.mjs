import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/django.mjs";

const origin = "https://saenuree3.kim130727.workers.dev";
const env = {
  EA_AUTH: { limit: async () => ({ success: true }) },
  ASSETS: { fetch: () => new Response("SPA") },
};

test("Django receives session, CSRF and original request body, without redirecting the Worker", async t => {
  const headers = { Origin: origin, Cookie: "sessionid=local", "X-CSRFToken": "csrf" };
  t.mock.method(globalThis, "fetch", async (request, options) => {
    assert.equal(request.url, "https://saenuree3.onrender.com/api/v1/auth/login/?next=home");
    assert.equal(request.method, "POST");
    assert.equal(await request.text(), "{}");
    for (const [key, value] of Object.entries(headers)) assert.equal(request.headers.get(key), value);
    assert.equal(options.redirect, "manual");
    return new Response(null, { status: 302, headers: {
      Location: "https://saenuree3.onrender.com/approvals/docs/",
      "Set-Cookie": "sessionid=rotated; HttpOnly; Secure",
    } });
  });
  const request = new Request(origin + "/api/v1/auth/login/?next=home", { method: "POST", headers, body: "{}" });
  const result = await worker.fetch(request, env);
  assert.equal(result.status, 302);
  assert.equal(result.headers.get("location"), origin + "/approvals/docs/");
  assert.match(result.headers.get("set-cookie"), /rotated/);
  assert.match(result.headers.get("cache-control"), /no-store/);
});

test("Django failures cannot resolve to SPA content or trial sessions", async t => {
  t.mock.method(globalThis, "fetch", async () => { throw new Error("offline"); });
  for (const path of ["/api/v1/me/", "/accounts/profile/", "/approvals/docs/", "/api/devstudio/tasks/"]) {
    const result = await worker.fetch(new Request(origin + path), env);
    assert.equal(result.status, 502);
    assert.ok((await result.json()).detail);
  }
  assert.equal(await (await worker.fetch(new Request(origin + "/"), env)).text(), "SPA");
});

test("login and signup open the same workspace app, while form posts stay with Django", async t => {
  t.mock.method(globalThis, "fetch", async request => new Response(request.method));
  for (const page of ["login", "signup"]) {
    const url = origin + "/accounts/" + page + "/?next=/approvals/docs/";
    const get = await worker.fetch(new Request(url), env);
    assert.equal(await get.text(), "SPA");
    const post = await worker.fetch(new Request(url, { method: "POST" }), env);
    assert.equal(await post.text(), "POST");
  }
});
