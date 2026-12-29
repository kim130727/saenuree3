import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, query, where, serverTimestamp, setDoc, deleteDoc } from "firebase/firestore";

let env;
const root = "churches/saenuree3";
const ref = (db, path) => doc(db, root + "/" + path);
const read = (db, path) => getDoc(ref(db, path));
const write = (db, path, data) => setDoc(ref(db, path), data);
const as = uid => env.authenticatedContext(uid).firestore();

before(async () => {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:19173", "Start the local emulator first");
  env = await initializeTestEnvironment({
    projectId: "demo-saenuree3",
    firestore: { host: "127.0.0.1", port: 19173,
      rules: await readFile(new URL("../../firestore.rules", import.meta.url), "utf8") },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    for (const [uid, role] of Object.entries({
      alice: "MEMBER", bob: "MEMBER", admin: "CHURCH_ADMIN",
      pastor: "PASTOR", finance: "FINANCE", disabled: "CHURCH_ADMIN",
    })) {
      await write(db, "access/" + uid, { active: uid !== "disabled", roles: [role], departmentIds: uid === "alice" ? ["a"] : [] });
      await write(db, "users/" + uid, { displayName: uid });
    }
    for (const [id, visibility, deleted] of [["mine","PRIVATE",false],["shared","DEPARTMENT",false],
      ["public","OFFICIAL",false],["trash","OFFICIAL",true]]) {
      await write(db, "documents/" + id, { ownerUid:"bob", departmentId:"a", visibility, deleted });
    }
    await write(db, "expenses/x", { requesterUid:"alice" });
    await write(db, "members/x", { name:"Sample" });
    await write(db, "budgets/x", { fiscalYear:2027 });
  });
});
after(async () => { await env?.cleanup(); });

test("anonymous, unprovisioned and disabled accounts cannot read even official data", async () => {
  for (const db of [env.unauthenticatedContext().firestore(), as("unknown"), as("disabled")]) {
    await assertFails(read(db,"documents/public"));
    await assertFails(read(db,"members/x"));
    await assertFails(write(db,"preferences/disabled",{home:"home", updatedAt:serverTimestamp()}));
  }
});

test("profiles cannot be enumerated, overwritten or used to grant roles", async () => {
  const db = as("alice");
  await assertSucceeds(read(db,"users/alice"));
  await assertFails(read(db,"users/bob"));
  await assertFails(getDocs(collection(db,root + "/users")));
  await assertFails(write(db,"users/alice",{ role:"CHURCH_ADMIN" }));
  await assertFails(write(db,"access/alice",{ active:true, roles:["CHURCH_ADMIN"] }));
  await assertFails(read(db,"access/alice"));
});

test("preferences require owner, exact fields, valid home and server timestamp", async () => {
  const db = as("alice");
  const prefs = {home:"office", updatedAt:serverTimestamp()};
  await assertSucceeds(write(db,"preferences/alice",prefs));
  await assertSucceeds(write(db,"preferences/alice",{...prefs,home:"erp"}));
  for (const patch of [{role:"FINANCE"},{home:"other"},{updatedAt:0}]) {
    await assertFails(write(db,"preferences/alice",{...prefs,...patch}));
  }
  await assertFails(write(db,"preferences/bob",prefs));
  await assertFails(deleteDoc(ref(db,"preferences/alice")));
});

test("document visibility, department, trash and query constraints", async () => {
  const db = as("alice");
  await assertSucceeds(read(as("bob"),"documents/mine"));
  await assertFails(read(db,"documents/mine"));
  await assertSucceeds(read(db,"documents/shared"));
  await assertFails(read(as("finance"),"documents/shared"));
  await assertSucceeds(read(db,"documents/public"));
  await assertFails(read(as("admin"),"documents/trash"));
  const docs = collection(db,root + "/documents");
  await assertFails(getDocs(docs));
  const result = await assertSucceeds(getDocs(query(docs,where("deleted","==",false),where("visibility","==","OFFICIAL"))));
  assert.equal(result.size,1);
});

test("directory and finance roles stay separate, requester sees only own expense", async () => {
  await assertSucceeds(read(as("pastor"),"members/x"));
  await assertFails(read(as("finance"),"members/x"));
  await assertFails(read(as("pastor"),"budgets/x"));
  await assertSucceeds(read(as("finance"),"budgets/x"));
  await assertSucceeds(read(as("alice"),"expenses/x"));
  await assertFails(read(as("bob"),"expenses/x"));
  await assertSucceeds(read(as("finance"),"expenses/x"));
});

test("server-only operations, nested data and other churches stay closed even to admins", async () => {
  const db = as("admin");
  for (const path of ["approvals/x","payments/x","audit/x","documents/mine/chunks/1","members/x/notes/n","unknown/x"]) {
    await assertFails(read(db,path));
    await assertFails(write(db,path,{status:"APPROVED"}));
  }
  for (const path of ["access/admin","members/x","departments/a","documents/mine","budgets/x","expenses/x"]) {
    await assertFails(write(db,path,{status:"PAID"}));
    await assertFails(deleteDoc(ref(db,path)));
  }
  await assertFails(getDoc(doc(db,"churches/other/members/x")));
  await assertFails(setDoc(doc(db,"churches/other/preferences/admin"),{home:"erp",updatedAt:serverTimestamp()}));
});

test("removing access blocks a previously authorized session without changing the profile", async () => {
  const db = as("revoked");
  const setAccess = active => env.withSecurityRulesDisabled(ctx =>
    write(ctx.firestore(), "access/revoked", {active, roles:["MEMBER"], departmentIds:["a"]}));
  await setAccess(true);
  await assertSucceeds(read(db,"documents/shared"));
  await setAccess(false);
  await assertFails(read(db,"documents/shared"));
  await assertFails(write(db,"preferences/revoked",{home:"home",updatedAt:serverTimestamp()}));
});

test("department and requester list queries are constrained to granted records", async () => {
  const db = as("alice");
  const docs = collection(db, root + "/documents");
  const shared = query(docs,where("deleted","==",false),where("visibility","==","DEPARTMENT"));
  await assertFails(getDocs(shared));
  const result = await assertSucceeds(getDocs(query(shared,where("departmentId","==","a"))));
  assert.equal(result.size,1);
  const expenses = collection(db, root + "/expenses");
  await assertFails(getDocs(expenses));
  await assertSucceeds(getDocs(query(expenses,where("requesterUid","==","alice"))));
  await assertFails(getDocs(query(expenses,where("requesterUid","==","bob"))));
});

test("host workspace ports execute rule-compliant Firestore queries and preference writes", async () => {
  const ts = (await import("typescript")).default;
  const firestoreLiteUrl = JSON.stringify(import.meta.resolve("firebase/firestore/lite"));
  const raw = (await readFile(new URL("../src/host/ports.ts", import.meta.url), "utf8"))
    .replaceAll('"firebase/firestore/lite"', firestoreLiteUrl)
    .replaceAll(
      '"./firestore"',
      JSON.stringify("data:text/javascript;base64," + Buffer.from('export const churchPath = "churches/saenuree3";').toString("base64")),
    );
  const { outputText } = ts.transpileModule(raw, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const { createHostWorkspacePorts } = await import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));

  const makePorts = (uid) =>
    createHostWorkspacePorts({
      db: as(uid),
      collection,
      doc,
      getDoc,
      getDocs,
      query,
      where,
      setDoc,
      serverTimestamp,
    });

  const alice = makePorts("alice");
  await assertSucceeds(alice.preferences.saveHome("alice", "office"));
  const pref = await assertSucceeds(alice.preferences.get("alice"));
  assert.equal(pref.home, "office");

  const official = await assertSucceeds(alice.documents.listOfficial());
  assert.deepEqual(official.map((d) => d.id), ["public"]);
  const deptDocs = await assertSucceeds(alice.documents.listDepartment("a"));
  assert.deepEqual(deptDocs.map((d) => d.id), ["shared"]);
  const myExpenses = await assertSucceeds(alice.approvals.listMyExpenses("alice"));
  assert.deepEqual(myExpenses.map((e) => e.id), ["x"]);
  await assertFails(alice.approvals.listAllExpenses());

  const bob = makePorts("bob");
  const bobMine = await assertSucceeds(bob.documents.listMine("bob"));
  assert.equal(bobMine.length, 3);
  await assertFails(bob.documents.listDepartment("a"));

  const finance = makePorts("finance");
  const allExpenses = await assertSucceeds(finance.approvals.listAllExpenses());
  assert.deepEqual(allExpenses.map((e) => e.id), ["x"]);
});
