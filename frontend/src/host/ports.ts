import type { FirebaseApp } from "firebase/app";
import {
  collection as liteCollection,
  doc as liteDoc,
  getDoc as liteGetDoc,
  getDocs as liteGetDocs,
  getFirestore as liteGetFirestore,
  query as liteQuery,
  serverTimestamp as liteServerTimestamp,
  setDoc as liteSetDoc,
  where as liteWhere,
} from "firebase/firestore/lite";
import { churchPath, type ChurchSettings, type WorkspacePreferences } from "./firestore";

export const VALID_HOME_VIEWS = ["home", "office", "members", "erp", "approvals"] as const;
export type HomeView = (typeof VALID_HOME_VIEWS)[number];

export interface UserProfileSummary {
  id: string;
  displayName?: string;
  email?: string;
  departmentIds?: string[];
}

export interface DepartmentSummary {
  id: string;
  name?: string;
  code?: string;
}

export interface MemberSummary {
  id: string;
  name?: string;
  status?: string;
  departmentName?: string;
  position?: string;
}

export interface BudgetSummary {
  id: string;
  fiscalYear?: number;
  name?: string;
  departmentId?: string;
  allocatedAmount?: number;
  usedAmount?: number;
}

export interface ApprovalCheckResult {
  approved: boolean;
  church: ChurchSettings | null;
  profile: UserProfileSummary | null;
}

export function isPermissionDeniedError(error: unknown): boolean {
  const code = (error as { code?: string })?.code;
  if (code === "permission-denied" || code === "PERMISSION_DENIED") return true;
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /permission[-_\s]?denied|missing or insufficient permissions/i.test(message);
}

export interface DocumentSummary {
  id: string;
  title: string;
  ownerUid: string;
  visibility: "PRIVATE" | "DEPARTMENT" | "OFFICIAL";
  departmentId?: string | null;
  deleted: boolean;
  version?: number;
  updatedAt?: unknown;
}

export interface ExpenseSummary {
  id: string;
  requesterUid: string;
  budgetId?: string;
  amount?: number;
  status?: string;
  updatedAt?: unknown;
}

export interface SaveDocumentRequest {
  documentId?: string;
  title: string;
  visibility: "PRIVATE" | "DEPARTMENT" | "OFFICIAL";
  departmentId?: string | null;
  contentBytes: Uint8Array;
  expectedVersion?: number;
}

export interface ApprovalSubmitRequest {
  documentId: string;
  title: string;
  approverUids: string[];
  note?: string;
}

export interface ApprovalDecisionRequest {
  approvalId: string;
  action: "APPROVE" | "REJECT" | "RECALL";
  comment?: string;
}

export interface PaymentConfirmRequest {
  expenseId: string;
  amount: number;
  referenceNo: string;
}

/**
 * Trusted server-side boundary for privileged writes (documents, approvals, payments).
 * Client-side Firestore rules intentionally block direct writes to these collections.
 */
export interface TrustedWorkspaceService {
  saveDocument(input: SaveDocumentRequest): Promise<{ documentId: string; version: number }>;
  submitApproval(input: ApprovalSubmitRequest): Promise<{ approvalId: string; status: string }>;
  decideApproval(input: ApprovalDecisionRequest): Promise<{ approvalId: string; status: string }>;
  confirmPayment(input: PaymentConfirmRequest): Promise<{ expenseId: string; status: string }>;
}

export class HostPortDisabledError extends Error {
  readonly code = "HOST_WRITE_DISABLED";
  constructor(message: string) {
    super(message);
    this.name = "HostPortDisabledError";
  }
}

export interface FirestoreOps {
  db: unknown;
  collection: (...args: any[]) => any;
  doc: (...args: any[]) => any;
  getDoc: (ref: any) => Promise<{ exists(): boolean; id: string; data(): any }>;
  getDocs: (q: any) => Promise<{ docs: Array<{ id: string; data(): any }> }>;
  query: (...args: any[]) => any;
  where: (field: string, op: any, value: any) => any;
  setDoc: (ref: any, data: any) => Promise<void>;
  serverTimestamp: () => any;
}

function mapDoc<T extends { id: string }>(snap: { id: string; data(): any }): T {
  return { id: snap.id, ...(snap.data() ?? {}) } as T;
}

function requireNonEmpty(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new Error(`${label} 값이 비어 있습니다.`);
  return trimmed;
}

export function createHostWorkspacePorts(
  ops: FirestoreOps,
  trustedService?: Partial<TrustedWorkspaceService>,
) {
  const church = ops.doc(ops.db, churchPath);
  const usersCol = ops.collection(church, "users");
  const preferencesCol = ops.collection(church, "preferences");
  const departmentsCol = ops.collection(church, "departments");
  const membersCol = ops.collection(church, "members");
  const documentsCol = ops.collection(church, "documents");
  const budgetsCol = ops.collection(church, "budgets");
  const expensesCol = ops.collection(church, "expenses");

  return {
    access: {
      async checkApproval(uid: string): Promise<ApprovalCheckResult> {
        const cleanUid = requireNonEmpty(uid, "uid");
        try {
          const churchSnap = await ops.getDoc(church);
          const churchData = churchSnap.exists() ? (churchSnap.data() as ChurchSettings) : null;
          let profile: UserProfileSummary | null = null;
          try {
            const userSnap = await ops.getDoc(ops.doc(usersCol, cleanUid));
            profile = userSnap.exists() ? mapDoc<UserProfileSummary>(userSnap) : null;
          } catch (err) {
            if (!isPermissionDeniedError(err)) throw err;
          }
          return { approved: true, church: churchData, profile };
        } catch (err) {
          if (isPermissionDeniedError(err)) {
            return { approved: false, church: null, profile: null };
          }
          throw err;
        }
      },
    },

    departments: {
      async list(): Promise<DepartmentSummary[]> {
        const snap = await ops.getDocs(departmentsCol);
        return snap.docs.map((item) => mapDoc<DepartmentSummary>(item));
      },
    },

    members: {
      async list(): Promise<MemberSummary[]> {
        const snap = await ops.getDocs(membersCol);
        return snap.docs.map((item) => mapDoc<MemberSummary>(item));
      },
    },

    budgets: {
      async list(): Promise<BudgetSummary[]> {
        const snap = await ops.getDocs(budgetsCol);
        return snap.docs.map((item) => mapDoc<BudgetSummary>(item));
      },
    },

    preferences: {
      async get(uid: string): Promise<WorkspacePreferences | null> {
        const cleanUid = requireNonEmpty(uid, "uid");
        const snap = await ops.getDoc(ops.doc(preferencesCol, cleanUid));
        return snap.exists() ? (snap.data() as WorkspacePreferences) : null;
      },
      async saveHome(uid: string, home: HomeView): Promise<void> {
        const cleanUid = requireNonEmpty(uid, "uid");
        if (!VALID_HOME_VIEWS.includes(home)) {
          throw new Error(`허용되지 않은 시작 화면입니다: ${home}`);
        }
        await ops.setDoc(ops.doc(preferencesCol, cleanUid), {
          home,
          updatedAt: ops.serverTimestamp(),
        });
      },
    },

    documents: {
      async listOfficial(): Promise<DocumentSummary[]> {
        const q = ops.query(
          documentsCol,
          ops.where("deleted", "==", false),
          ops.where("visibility", "==", "OFFICIAL"),
        );
        const snap = await ops.getDocs(q);
        return snap.docs.map((item) => mapDoc<DocumentSummary>(item));
      },
      async listMine(uid: string): Promise<DocumentSummary[]> {
        const cleanUid = requireNonEmpty(uid, "uid");
        const q = ops.query(
          documentsCol,
          ops.where("deleted", "==", false),
          ops.where("ownerUid", "==", cleanUid),
        );
        const snap = await ops.getDocs(q);
        return snap.docs.map((item) => mapDoc<DocumentSummary>(item));
      },
      async listDepartment(departmentId: string): Promise<DocumentSummary[]> {
        const cleanDept = requireNonEmpty(departmentId, "departmentId");
        const q = ops.query(
          documentsCol,
          ops.where("deleted", "==", false),
          ops.where("visibility", "==", "DEPARTMENT"),
          ops.where("departmentId", "==", cleanDept),
        );
        const snap = await ops.getDocs(q);
        return snap.docs.map((item) => mapDoc<DocumentSummary>(item));
      },
      async get(documentId: string): Promise<DocumentSummary | null> {
        const cleanId = requireNonEmpty(documentId, "documentId");
        const snap = await ops.getDoc(ops.doc(documentsCol, cleanId));
        return snap.exists() ? mapDoc<DocumentSummary>(snap) : null;
      },
      async save(input: SaveDocumentRequest): Promise<{ documentId: string; version: number }> {
        if (!trustedService?.saveDocument) {
          throw new HostPortDisabledError(
            "신뢰된 문서 저장 서버가 연결되기 전까지 문서 쓰기는 중단되어 있습니다.",
          );
        }
        return trustedService.saveDocument(input);
      },
    },

    approvals: {
      async listMyExpenses(uid: string): Promise<ExpenseSummary[]> {
        const cleanUid = requireNonEmpty(uid, "uid");
        const q = ops.query(expensesCol, ops.where("requesterUid", "==", cleanUid));
        const snap = await ops.getDocs(q);
        return snap.docs.map((item) => mapDoc<ExpenseSummary>(item));
      },
      async listAllExpenses(): Promise<ExpenseSummary[]> {
        const snap = await ops.getDocs(expensesCol);
        return snap.docs.map((item) => mapDoc<ExpenseSummary>(item));
      },
      async submit(input: ApprovalSubmitRequest): Promise<{ approvalId: string; status: string }> {
        if (!trustedService?.submitApproval) {
          throw new HostPortDisabledError(
            "신뢰된 전자결재 서버가 연결되기 전까지 결재 상신은 중단되어 있습니다.",
          );
        }
        return trustedService.submitApproval(input);
      },
      async decide(input: ApprovalDecisionRequest): Promise<{ approvalId: string; status: string }> {
        if (!trustedService?.decideApproval) {
          throw new HostPortDisabledError(
            "신뢰된 전자결재 서버가 연결되기 전까지 결재 처리는 중단되어 있습니다.",
          );
        }
        return trustedService.decideApproval(input);
      },
      async confirmPayment(input: PaymentConfirmRequest): Promise<{ expenseId: string; status: string }> {
        if (!trustedService?.confirmPayment) {
          throw new HostPortDisabledError(
            "신뢰된 전자결재 서버가 연결되기 전까지 지급 확정은 중단되어 있습니다.",
          );
        }
        return trustedService.confirmPayment(input);
      },
    },
  };
}

export type HostWorkspacePorts = ReturnType<typeof createHostWorkspacePorts>;

export function createLiteHostWorkspacePorts(
  app: FirebaseApp,
  trustedService?: Partial<TrustedWorkspaceService>,
) {
  if (app.options.projectId !== "saenuree3") {
    throw new Error("잘못된 Firestore 프로젝트입니다.");
  }
  return createHostWorkspacePorts(
    {
      db: liteGetFirestore(app),
      collection: liteCollection,
      doc: liteDoc,
      getDoc: liteGetDoc,
      getDocs: liteGetDocs,
      query: liteQuery,
      where: liteWhere,
      setDoc: liteSetDoc,
      serverTimestamp: liteServerTimestamp,
    },
    trustedService,
  );
}
