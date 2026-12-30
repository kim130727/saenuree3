import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

async function loadTs(relPath, replacements = {}) {
  let code = await readFile(new URL(relPath, import.meta.url), "utf8");
  for (const [from, to] of Object.entries(replacements)) {
    code = code.replaceAll(from, to);
  }
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));
}

test("host workspace ports fail closed for privileged writes unless trusted service is injected", async () => {
  const firestoreLiteUrl = JSON.stringify(import.meta.resolve("firebase/firestore/lite"));
  const firestoreHelper = await loadTs("../src/host/firestore.ts", {
    '"firebase/firestore/lite"': firestoreLiteUrl,
  });
  const ports = await loadTs("../src/host/ports.ts", {
    '"firebase/firestore/lite"': firestoreLiteUrl,
    '"./firestore"': JSON.stringify(
      "data:text/javascript;base64," +
        Buffer.from(`export const churchPath = ${JSON.stringify(firestoreHelper.churchPath)};`).toString("base64"),
    ),
  });

  const noopOps = {
    db: {},
    collection: () => ({}),
    doc: () => ({}),
    getDoc: async () => ({ exists: () => false, id: "", data: () => null }),
    getDocs: async () => ({ docs: [] }),
    query: () => ({}),
    where: () => ({}),
    setDoc: async () => {},
    serverTimestamp: () => "TS",
  };

  const disabled = ports.createHostWorkspacePorts(noopOps);
  await assert.rejects(
    disabled.documents.save({
      title: "테스트",
      visibility: "PRIVATE",
      contentBytes: new Uint8Array([1]),
    }),
    (err) => err.code === "HOST_WRITE_DISABLED",
  );
  await assert.rejects(
    disabled.approvals.submit({ documentId: "d1", title: "결재", approverUids: ["admin"] }),
    (err) => err.code === "HOST_WRITE_DISABLED",
  );
  await assert.rejects(
    disabled.approvals.decide({ approvalId: "a1", action: "APPROVE" }),
    (err) => err.code === "HOST_WRITE_DISABLED",
  );
  await assert.rejects(
    disabled.approvals.confirmPayment({ expenseId: "e1", amount: 1000, referenceNo: "REF-1" }),
    (err) => err.code === "HOST_WRITE_DISABLED",
  );
  await assert.rejects(disabled.preferences.saveHome("alice", "invalid"), /허용되지 않은 시작 화면/);

  const calls = [];
  const enabled = ports.createHostWorkspacePorts(noopOps, {
    saveDocument: async (input) => {
      calls.push(["saveDocument", input.title]);
      return { documentId: "doc-1", version: 1 };
    },
    submitApproval: async (input) => {
      calls.push(["submitApproval", input.documentId]);
      return { approvalId: "apr-1", status: "PENDING" };
    },
  });
  assert.deepEqual(
    await enabled.documents.save({ title: "계획서", visibility: "OFFICIAL", contentBytes: new Uint8Array([1]) }),
    { documentId: "doc-1", version: 1 },
  );
  assert.deepEqual(
    await enabled.approvals.submit({ documentId: "doc-1", title: "계획서", approverUids: ["pastor"] }),
    { approvalId: "apr-1", status: "PENDING" },
  );
  assert.deepEqual(calls, [
    ["saveDocument", "계획서"],
    ["submitApproval", "doc-1"],
  ]);
  assert.throws(() => ports.createLiteHostWorkspacePorts({ options: { projectId: "other" } }));
});

test("host workspace ports checkApproval distinguishes approved vs permission-denied accounts", async () => {
  const firestoreLiteUrl = JSON.stringify(import.meta.resolve("firebase/firestore/lite"));
  const firestoreHelper = await loadTs("../src/host/firestore.ts", {
    '"firebase/firestore/lite"': firestoreLiteUrl,
  });
  const ports = await loadTs("../src/host/ports.ts", {
    '"firebase/firestore/lite"': firestoreLiteUrl,
    '"./firestore"': JSON.stringify(
      "data:text/javascript;base64," +
        Buffer.from(`export const churchPath = ${JSON.stringify(firestoreHelper.churchPath)};`).toString("base64"),
    ),
  });

  const deniedPorts = ports.createHostWorkspacePorts({
    db: {},
    collection: (_root, name) => ({ name }),
    doc: (...args) => ({ args }),
    getDoc: async () => {
      const err = new Error("Missing or insufficient permissions.");
      err.code = "permission-denied";
      throw err;
    },
    getDocs: async () => ({ docs: [] }),
    query: () => ({}),
    where: () => ({}),
    setDoc: async () => {},
    serverTimestamp: () => "TS",
  });
  assert.deepEqual(await deniedPorts.access.checkApproval("unapproved-uid"), {
    approved: false,
    church: null,
    profile: null,
  });

  const approvedPorts = ports.createHostWorkspacePorts({
    db: {},
    collection: (_root, name) => ({ name }),
    doc: (parent, id) => ({ parent, id }),
    getDoc: async (ref) => {
      if (ref.id === "churches/saenuree3") {
        return {
          exists: () => true,
          id: "saenuree3",
          data: () => ({ name: "새누리3교회", schemaVersion: 1, timeZone: "Asia/Seoul", currency: "KRW" }),
        };
      }
      if (ref.parent?.name === "users" && ref.id === "alice") {
        return { exists: () => true, id: "alice", data: () => ({ displayName: "김새누리", departmentIds: ["a"] }) };
      }
      return { exists: () => false, id: "", data: () => null };
    },
    getDocs: async (col) => ({
      docs: [{ id: col.name + "-1", data: () => ({ name: "샘플" }) }],
    }),
    query: () => ({}),
    where: () => ({}),
    setDoc: async () => {},
    serverTimestamp: () => "TS",
  });

  const approved = await approvedPorts.access.checkApproval("alice");
  assert.equal(approved.approved, true);
  assert.equal(approved.church.name, "새누리3교회");
  assert.equal(approved.profile.displayName, "김새누리");
  assert.deepEqual((await approvedPorts.departments.list()).map((d) => d.id), ["departments-1"]);
  assert.deepEqual((await approvedPorts.members.list()).map((m) => m.id), ["members-1"]);
  assert.deepEqual((await approvedPorts.budgets.list()).map((b) => b.id), ["budgets-1"]);
});
