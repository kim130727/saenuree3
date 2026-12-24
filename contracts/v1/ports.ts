// Host-injected product interfaces. No Django imports, credentials or HTTP routes.
export interface HostContext {
  church: { id: number; name: string; slug: string };
  user: { id: number; display_name: string } | null;
}

export interface MyMember {
  id: number;
  name: string;
  birth_date: string | null;
  address: string;
  updated_at: string;
}

export type LinkState =
  | { state: "UNLINKED" | "PENDING" | "REJECTED" }
  | { state: "LINKED"; member: MyMember };

export interface MembersPort {
  readMine(): Promise<LinkState>;
  requestLink(): Promise<void>;
  changeMyAddress(address: string, expectedUpdatedAt: string): Promise<MyMember>;
}

export interface LinkReviewPort {
  pending(): Promise<{ request_id: number; user_id: number; display_name: string }[]>;
  decide(requestId: number, decision: { approve: true; member_id: number } | { approve: false }): Promise<void>;
}

export interface Payable {
  id: number;
  approval_document_id: number;
  title: string;
  department_name: string;
  total_amount: number;
  paid_amount: number;
  remaining_amount: number;
  status: "APPROVED" | "PARTIALLY_PAID";
}

export interface PaymentsPort {
  queue(page: number): Promise<{ items: Payable[]; count: number; remaining_total: number }>;
  confirm(expenseId: number, amount: number, referenceNo: string): Promise<void>;
}

// The host maps its own numeric document ID or a local file handle to this session.
export interface OfficeFilePort {
  read(): Promise<{ buffer: ArrayBuffer; etag: string }>;
  save(bytes: Uint8Array, expectedEtag: string): Promise<{ version: number; etag: string }>;
}
