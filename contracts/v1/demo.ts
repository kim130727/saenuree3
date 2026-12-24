// Memory-only demo. Never include this module in a product's published exports.
import type { LinkReviewPort, LinkState, MembersPort, MyMember, OfficeFilePort, Payable, PaymentsPort } from "./ports";

export function createMembersDemo() {
  let member: MyMember = {
    id: 42, name: "가상 교인", birth_date: "1990-01-01", address: "예시마을 1",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
  let state: LinkState["state"] = "UNLINKED";
  let requestId = 0;
  const mine: MembersPort = {
    async readMine() {
      return state === "LINKED" ? { state, member: { ...member } } : { state };
    },
    async requestLink() {
      if (state === "LINKED" || state === "PENDING") throw new Error("CONFLICT");
      requestId++;
      state = "PENDING";
    },
    async changeMyAddress(address, expectedUpdatedAt) {
      if (state !== "LINKED") throw new Error("FORBIDDEN");
      if (expectedUpdatedAt !== member.updated_at) throw new Error("CONFLICT");
      member = { ...member, address: address.trim(),
        updated_at: new Date(Date.parse(member.updated_at) + 1000).toISOString() };
      return { ...member };
    },
  };
  const review: LinkReviewPort = {
    async pending() {
      return state === "PENDING"
        ? [{ request_id: requestId, user_id: 7, display_name: "가상 신청자" }] : [];
    },
    async decide(id, decision) {
      if (state !== "PENDING" || id !== requestId) throw new Error("CONFLICT");
      if (decision.approve && decision.member_id !== member.id) throw new Error("NOT_FOUND");
      state = decision.approve ? "LINKED" : "REJECTED";
    },
  };
  return { mine, review, inspectAsManager: () => ({ ...member }) };
}

export function createPaymentsDemo(): PaymentsPort {
  const expense = {
    id: 31, approval_document_id: 77, title: "교육 자료 구입", department_name: "예시 교육부",
    total_amount: 300000, paid_amount: 0,
  };
  const used = new Set<string>();
  return {
    async queue(page) {
      if (!Number.isInteger(page) || page < 1) throw new Error("INVALID_PAGE");
      const remaining = expense.total_amount - expense.paid_amount;
      const items: Payable[] = remaining && page === 1 ? [{
        ...expense, remaining_amount: remaining,
        status: expense.paid_amount ? "PARTIALLY_PAID" : "APPROVED",
      }] : [];
      return { items, count: remaining ? 1 : 0, remaining_total: remaining };
    },
    async confirm(id, amount, referenceNo) {
      if (id !== expense.id) throw new Error("NOT_FOUND");
      const ref = referenceNo.trim();
      if (!ref || used.has(ref)) throw new Error("INVALID_REFERENCE");
      if (!Number.isSafeInteger(amount) || amount <= 0 || amount > expense.total_amount - expense.paid_amount)
        throw new Error("INVALID_AMOUNT");
      used.add(ref);
      expense.paid_amount += amount;
    },
  };
}

export function createOfficeDemo(initial: Uint8Array): OfficeFilePort {
  let data = new Uint8Array(initial);
  let version = 1;
  return {
    async read() { return { buffer: data.slice().buffer, etag: String(version) }; },
    async save(bytes, expectedEtag) {
      if (expectedEtag !== String(version)) throw new Error("CONFLICT");
      data = new Uint8Array(bytes);
      version++;
      return { version, etag: String(version) };
    },
  };
}
