import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../../contracts/v1/demo.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { createMembersDemo, createPaymentsDemo, createOfficeDemo } =
  await import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));

test("membership demo shares one record only after approval and rejects stale edits", async () => {
  const { mine, review, inspectAsManager } = createMembersDemo();
  assert.deepEqual(await mine.readMine(), { state: "UNLINKED" });
  await mine.requestLink();
  await assert.rejects(mine.requestLink(), /CONFLICT/);
  assert.deepEqual(await mine.readMine(), { state: "PENDING" });
  await assert.rejects(mine.changeMyAddress("X", ""), /FORBIDDEN/);
  const [request] = await review.pending();
  const member = inspectAsManager();
  assert.notEqual(request.user_id, member.id);
  await review.decide(request.request_id, { approve: true, member_id: member.id });
  assert.deepEqual(await mine.readMine(), { state: "LINKED", member });
  const saved = await mine.changeMyAddress("예시마을 2", member.updated_at);
  assert.equal(saved.address, "예시마을 2");
  assert.deepEqual(inspectAsManager(), saved);
  await assert.rejects(mine.changeMyAddress("X", member.updated_at), /CONFLICT/);
});

test("rejected requests expose no personal data and cannot approve a later request", async () => {
  const { mine, review } = createMembersDemo();
  await mine.requestLink();
  const [old] = await review.pending();
  await review.decide(old.request_id, { approve: false });
  assert.deepEqual(await mine.readMine(), { state: "REJECTED" });
  await mine.requestLink();
  await assert.rejects(review.decide(old.request_id, { approve: true, member_id: 42 }), /CONFLICT/);
});

test("payments demo counts the unpaid balance and rejects duplicate and excess payments", async () => {
  const api = createPaymentsDemo();
  const { items: [item] } = await api.queue(1);
  assert.equal(item.status, "APPROVED");
  await api.confirm(item.id, 100000, "A");
  await assert.rejects(api.confirm(item.id, 100000, "A"), /INVALID_REFERENCE/);
  await assert.rejects(api.confirm(item.id, 200001, "B"), /INVALID_AMOUNT/);
  const partial = await api.queue(1);
  assert.equal(partial.remaining_total, 200000);
  assert.equal(partial.items[0].status, "PARTIALLY_PAID");
  await api.confirm(item.id, 200000, "B");
  assert.deepEqual(await api.queue(1), { items: [], count: 0, remaining_total: 0 });
});

test("office demo keeps a private byte copy and rejects a stale save", async () => {
  const file = createOfficeDemo(Uint8Array.of(1));
  const { etag } = await file.read();
  const edit = Uint8Array.of(2);
  await file.save(edit, etag);
  edit[0] = 3;
  await assert.rejects(file.save(edit, etag), /CONFLICT/);
  assert.deepEqual(new Uint8Array((await file.read()).buffer), Uint8Array.of(2));
});

test("only the host initializes a single saenuree3 Firebase web app", async () => {
  const { deleteApp, getApps } = await import("firebase/app");
  const code = await readFile(new URL("../src/host/firebase.ts", import.meta.url), "utf8");
  const js = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText.replace('"firebase/app"', JSON.stringify(import.meta.resolve("firebase/app")));
  const { initializeHostFirebase } = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
  assert.equal(initializeHostFirebase({}), null);
  const config = { projectId: "saenuree3", appId: "test-app", apiKey: "test-only" };
  assert.throws(() => initializeHostFirebase({ ...config, projectId: "demo" }));
  const app = initializeHostFirebase(config);
  try {
    assert.equal(initializeHostFirebase(config), app);
    assert.throws(() => initializeHostFirebase({ ...config, appId: "another" }));
    assert.equal(getApps().length, 1);
  } finally {
    await deleteApp(app);
  }
});

test("Hanabok packages use host adapters without Firebase runtime dependencies", async () => {
  for (const name of ["erp", "members", "office"]) {
    const dir = new URL("../node_modules/@hanabok/" + name + "/", import.meta.url);
    const pkg = JSON.parse(await readFile(new URL("package.json", dir), "utf8"));
    for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies })) {
      assert.doesNotMatch(dep, /^(?:@firebase\/|firebase(?:$|-)|pg$|mysql|sqlite)/);
    }
    const plugin = await readFile(new URL("../src/plugins/" + name + ".tsx", import.meta.url), "utf8");
    assert.doesNotMatch(plugin, /firebase|firestore|demo\/adapters/i);
    assert.ok(plugin.includes("@hanabok/" + name));
  }
});

test("host references use only the saenuree3 default database and church", async () => {
  const { initializeApp, deleteApp } = await import("firebase/app");
  const source = await readFile(new URL("../src/host/firestore.ts", import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText.replace('"firebase/firestore/lite"', JSON.stringify(import.meta.resolve("firebase/firestore/lite")));
  const { hostCollections } = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
  const app = initializeApp({ projectId: "saenuree3" });
  try {
    const refs = hostCollections(app);
    assert.equal(refs.church.path, "churches/saenuree3");
    for (const name of ["users","preferences","departments","members","documents","budgets","expenses"]) {
      assert.equal(refs[name].path, "churches/saenuree3/" + name);
      assert.equal(refs[name].firestore, refs.church.firestore);
    }
    assert.throws(() => hostCollections({ options: { projectId: "other" } }));
  } finally {
    await deleteApp(app);
  }
});

test("host can bundle the installed product entry points together", async () => {
  const { build } = await import("vite");
  const result = await build({
    configFile: false,
    logLevel: "error",
    build: {
      write: false,
      minify: false,
      lib: { entry: "tests/product-entry.js", formats: ["es"], fileName: "integration" },
      rollupOptions: {
        external: id => /^(?:react(?:-dom)?(?:\/|$)|@betteroffice\/|@rhwp\/)/.test(id),
      },
    },
  });
  const chunk = result[0].output.find(item => item.isEntry);
  assert.deepEqual(chunk.exports.sort(), [
    "ApprovalListCard", "ErpWorkspace", "HanabokOfficeWorkspace", "MembersWorkspace",
  ]);
});
