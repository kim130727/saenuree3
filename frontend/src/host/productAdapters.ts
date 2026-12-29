import type {
  OfficeDocType,
  OfficeDocumentDetail,
  OfficeDocumentItem,
  OfficeTemplatesPort,
  OfficeWorkspacePort,
} from "@hanabok/office";
import type {
  MemberDetail,
  MemberItem,
  MembersWorkspacePort,
} from "@hanabok/members";
import {
  HostPortDisabledError,
  isPermissionDeniedError,
  type HostWorkspacePorts,
} from "./ports";

const MIME_BY_TYPE: Record<OfficeDocType, string> = {
  HWP: "application/x-hwp",
  HWPX: "application/hwp+zip",
  DOCX: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  XLSX: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  PPTX: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  PDF: "application/pdf",
  HTML: "text/html",
  MD: "text/markdown",
  TXT: "text/plain",
};

const LABEL_BY_TYPE: Record<OfficeDocType, string> = {
  HWP: "한글 (.hwp)",
  HWPX: "한글 (.hwpx)",
  DOCX: "워드 (.docx)",
  XLSX: "엑셀 (.xlsx)",
  PPTX: "파워포인트 (.pptx)",
  PDF: "PDF (.pdf)",
  HTML: "HTML (.html)",
  MD: "Markdown (.md)",
  TXT: "텍스트 (.txt)",
};

function inferDocType(filename: string, explicit?: string): OfficeDocType {
  const upper = (explicit ?? "").toUpperCase();
  if (upper in MIME_BY_TYPE) return upper as OfficeDocType;
  const ext = filename.split(".").pop()?.toUpperCase() ?? "";
  if (ext in MIME_BY_TYPE) return ext as OfficeDocType;
  return "MD";
}

function nowIso(): string {
  return new Date().toISOString();
}

function makeEtag(id: number, version: number): string {
  return `local-${id}-v${version}`;
}

interface LocalDocEntry {
  item: OfficeDocumentItem;
  bytes: Uint8Array;
  textContent: string | null;
}

/**
 * Browser-session Office adapter for local file open/edit/copy-save
 * without calling retired backend APIs or writing directly to Firestore.
 */
export function createLocalOfficeWorkspacePort(user: {
  uid: string;
  email: string;
  displayName: string;
}): { api: OfficeWorkspacePort; templatesApi: OfficeTemplatesPort } {
  let seq = 1;
  const docs = new Map<number, LocalDocEntry>();
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const makeItem = (
    id: number,
    title: string,
    docType: OfficeDocType,
    size: number,
    visibility: "PRIVATE" | "DEPARTMENT" | "OFFICIAL" = "PRIVATE",
  ): OfficeDocumentItem => {
    const ts = nowIso();
    return {
      id,
      title,
      doc_type: docType,
      doc_type_label: LABEL_BY_TYPE[docType],
      mime_type: MIME_BY_TYPE[docType],
      visibility,
      visibility_label:
        visibility === "OFFICIAL" ? "공식 문서" : visibility === "DEPARTMENT" ? "부서 문서" : "로컬 세션 문서",
      created_by: {
        id: 1,
        username: user.email || user.uid,
        display_name: user.displayName || user.email || "승인 사용자",
      },
      department: null,
      storage_provider: "local-session",
      storage_folder_id: null,
      file_size: size,
      content_sha256: "",
      remote_etag: makeEtag(id, 1),
      sync_status: "LOCAL_ONLY",
      version: 1,
      is_starred: false,
      approval_document_id: null,
      last_opened_at: ts,
      created_at: ts,
      updated_at: ts,
    };
  };

  const api: OfficeWorkspacePort = {
    async listDocuments(params) {
      let list = Array.from(docs.values()).map((entry) => entry.item);
      if (params?.doc_type) {
        const dt = params.doc_type.toUpperCase();
        list = list.filter((d) => d.doc_type === dt);
      }
      if (params?.q?.trim()) {
        const q = params.q.trim().toLowerCase();
        list = list.filter((d) => d.title.toLowerCase().includes(q));
      }
      return { documents: list.sort((a, b) => b.updated_at.localeCompare(a.updated_at)) };
    },

    async createDocument(payload) {
      const id = seq++;
      const docType = inferDocType(payload.title, payload.doc_type);
      const isText = docType === "HTML" || docType === "MD" || docType === "TXT";
      const textContent = isText ? (payload.content ?? "") : null;
      const bytes = isText ? encoder.encode(textContent ?? "") : new Uint8Array(0);
      const visibility =
        payload.visibility === "OFFICIAL" || payload.visibility === "DEPARTMENT"
          ? payload.visibility
          : "PRIVATE";
      const item = makeItem(id, payload.title.trim() || "새 문서", docType, bytes.byteLength, visibility);
      docs.set(id, { item, bytes, textContent });
      return { document: item };
    },

    async uploadDocument(payload) {
      const id = seq++;
      const docType = inferDocType(payload.file.name);
      const buf = new Uint8Array(await payload.file.arrayBuffer());
      const isText = docType === "HTML" || docType === "MD" || docType === "TXT";
      const textContent = isText ? decoder.decode(buf) : null;
      const baseTitle = payload.title?.trim() || payload.file.name.replace(/\.[^.]+$/, "") || "업로드 문서";
      const item = makeItem(id, baseTitle, docType, buf.byteLength, "PRIVATE");
      docs.set(id, { item, bytes: buf, textContent });
      return { document: item };
    },

    async getDocument(id): Promise<OfficeDocumentDetail> {
      const entry = docs.get(id);
      if (!entry) throw new Error("로컬 세션에서 해당 문서를 찾을 수 없습니다.");
      entry.item = { ...entry.item, last_opened_at: nowIso() };
      return {
        document: entry.item,
        can_edit: true,
        text_content: entry.textContent,
        revisions: [
          {
            version_number: entry.item.version,
            content_sha256: "",
            file_size: entry.bytes.byteLength,
            note: "로컬 브라우저 세션",
            created_at: entry.item.updated_at,
          },
        ],
      };
    },

    async getDocumentBytes(id) {
      const entry = docs.get(id);
      if (!entry) throw new Error("로컬 세션에서 해당 문서 파일을 찾을 수 없습니다.");
      const copy = new Uint8Array(entry.bytes.byteLength);
      copy.set(entry.bytes);
      return {
        buffer: copy.buffer,
        etag: entry.item.remote_etag,
        title: entry.item.title,
      };
    },

    async saveDocumentBytes(id, bytes) {
      const entry = docs.get(id);
      if (!entry) throw new Error("로컬 세션에서 해당 문서를 찾을 수 없습니다.");
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const nextVersion = entry.item.version + 1;
      const isText = entry.item.doc_type === "HTML" || entry.item.doc_type === "MD" || entry.item.doc_type === "TXT";
      entry.bytes = copy;
      entry.textContent = isText ? decoder.decode(copy) : null;
      entry.item = {
        ...entry.item,
        file_size: copy.byteLength,
        version: nextVersion,
        remote_etag: makeEtag(id, nextVersion),
        updated_at: nowIso(),
      };
      return { document: entry.item };
    },

    async updateDocument(id, payload) {
      const entry = docs.get(id);
      if (!entry) throw new Error("로컬 세션에서 해당 문서를 찾을 수 없습니다.");
      const nextVersion = payload.content !== undefined ? entry.item.version + 1 : entry.item.version;
      if (payload.content !== undefined) {
        entry.textContent = payload.content;
        entry.bytes = encoder.encode(payload.content);
      }
      entry.item = {
        ...entry.item,
        title: payload.title !== undefined ? payload.title : entry.item.title,
        is_starred: payload.is_starred !== undefined ? payload.is_starred : entry.item.is_starred,
        file_size: entry.bytes.byteLength,
        version: nextVersion,
        remote_etag: makeEtag(id, nextVersion),
        updated_at: nowIso(),
      };
      return { document: entry.item };
    },

    async deleteDocument(id) {
      docs.delete(id);
      return { ok: true };
    },

    async getOnlyOfficeConfig() {
      return { configured: false, detail: "내장 웹 편집기를 사용 중입니다." };
    },
  };

  const templatesApi: OfficeTemplatesPort = {
    async listTemplates() {
      return { can_manage: false, templates: [] };
    },
    async createTemplate() {
      throw new HostPortDisabledError("템플릿 등록은 신뢰된 서버 연결 후 활성화됩니다.");
    },
    async listSubmissions() {
      return { submissions: [] };
    },
    async createSubmission() {
      throw new HostPortDisabledError("템플릿 신청서 제출은 신뢰된 서버 연결 후 활성화됩니다.");
    },
  };

  return { api, templatesApi };
}

/**
 * Read-only ERP adapter backed by Firestore HostWorkspacePorts.
 * Never performs HTTP calls to retired /api/ endpoints; privileged writes fail closed.
 */
export function createHostErpApiRequest(ports: HostWorkspacePorts, uid: string) {
  return async function erpApiRequest<T>(path: string, init?: RequestInit): Promise<T> {
    const method = (init?.method ?? "GET").toUpperCase();
    if (method !== "GET") {
      throw new HostPortDisabledError(
        "신뢰된 전자결재·재정 서버가 연결되기 전까지 등록·승인·지급 확정은 중단되어 있습니다.",
      );
    }

    if (path.startsWith("/api/v1/erp/budgets/")) {
      let budgetList: Awaited<ReturnType<HostWorkspacePorts["budgets"]["list"]>> = [];
      try {
        budgetList = await ports.budgets.list();
      } catch (err) {
        if (!isPermissionDeniedError(err)) throw err;
      }
      const years = Array.from(
        new Set(budgetList.map((b) => b.fiscalYear).filter((y): y is number => typeof y === "number")),
      );
      const currentYear = new Date().getFullYear();
      const fiscalYears = (years.length > 0 ? years : [currentYear]).map((year, idx) => ({
        id: idx + 1,
        year,
        status: "ACTIVE",
      }));
      const lines = budgetList.map((b, idx) => {
        const allocated = typeof b.allocatedAmount === "number" ? b.allocatedAmount : 0;
        const executed = typeof b.usedAmount === "number" ? b.usedAmount : 0;
        return {
          id: idx + 1,
          item_code: b.id,
          item_name: b.name ?? b.id,
          direction: "EXPENSE" as const,
          category_name: "예산",
          department_name: b.departmentId ?? "-",
          amount: allocated,
          approved_amount: allocated,
          reserved_amount: 0,
          executed_amount: executed,
          available_amount: Math.max(0, allocated - executed),
          basis_note: "",
        };
      });
      return {
        permissions: {
          can_manage_budget: false,
          can_approve_budget: false,
          can_create_expense: false,
          can_confirm_payment: false,
        },
        fiscal_years: fiscalYears,
        versions: [],
        selected_version_id: null,
        lines,
      } as T;
    }

    if (path.startsWith("/api/v1/erp/expenses/")) {
      let list: Awaited<ReturnType<HostWorkspacePorts["approvals"]["listAllExpenses"]>>;
      try {
        list = await ports.approvals.listAllExpenses();
      } catch (err) {
        if (!isPermissionDeniedError(err)) throw err;
        list = await ports.approvals.listMyExpenses(uid);
      }
      const currentYear = new Date().getFullYear();
      const expenses = list.map((e, idx) => {
        const total = typeof e.amount === "number" ? e.amount : 0;
        const isPaid = e.status === "PAID";
        return {
          id: idx + 1,
          fiscal_year: currentYear,
          title: e.budgetId ? `${e.budgetId} (${e.id})` : e.id,
          total_amount: total,
          paid_amount: isPaid ? total : 0,
          remaining_amount: isPaid ? 0 : total,
          status: e.status ?? "DRAFT",
          status_label: e.status ?? "조회 전용",
          approval_document_id: null,
          approval_status: null,
        };
      });
      return { expenses } as T;
    }

    if (path.startsWith("/api/v1/erp/recurring/")) return { schedules: [] } as T;
    if (path.startsWith("/api/v1/erp/funds/")) return { funds: [] } as T;
    if (path.startsWith("/api/v1/erp/donations/")) return { donations: [] } as T;
    if (path.startsWith("/api/v1/erp/journal-entries/")) return { entries: [] } as T;
    if (path.startsWith("/api/v1/erp/bank-reconciliations/")) return { reconciliations: [] } as T;

    throw new HostPortDisabledError("현재 읽기·조회 모드에서는 해당 행정 API가 지원되지 않습니다.");
  };
}

/**
 * Read-only Members adapter backed by Firestore HostWorkspacePorts.
 * Privileged writes fail closed until TrustedWorkspaceService is connected.
 */
export function createHostMembersWorkspacePortFromFirestore(
  ports: HostWorkspacePorts,
): MembersWorkspacePort {
  let cached: MemberItem[] = [];

  async function loadAll(): Promise<MemberItem[]> {
    try {
      const raw = await ports.members.list();
      cached = raw.map((m, idx) => ({
        id: idx + 1,
        member_no: m.id,
        user_id: null,
        name: m.name ?? m.id,
        phone: "",
        email: "",
        position: m.position ?? "",
        status: m.status ?? "ACTIVE",
        status_label: m.status ?? "재적",
        gender: "U",
        is_minor: false,
        registered_at: null,
      }));
      return cached;
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        throw new Error("교적 열람은 목회자(PASTOR·MINISTER) 또는 관리자(CHURCH_ADMIN) 권한이 필요합니다.");
      }
      throw err;
    }
  }

  const writeDisabled = () =>
    Promise.reject(
      new HostPortDisabledError("신뢰된 교적 서버가 연결되기 전까지 성도 등록·수정은 중단되어 있습니다."),
    );

  return {
    async listMembers(params = {}) {
      const all = await loadAll();
      let filtered = all;
      if (params.q?.trim()) {
        const q = params.q.trim().toLowerCase();
        filtered = filtered.filter(
          (m) =>
            m.name.toLowerCase().includes(q) ||
            m.member_no.toLowerCase().includes(q) ||
            m.position.toLowerCase().includes(q),
        );
      }
      if (params.status) {
        filtered = filtered.filter((m) => m.status === params.status);
      }
      if (params.position) {
        filtered = filtered.filter((m) => m.position === params.position);
      }
      const page = params.page ?? 1;
      const pageSize = params.page_size ?? 100;
      const start = (page - 1) * pageSize;
      const slice = filtered.slice(start, start + pageSize);
      return {
        can_manage: false,
        can_import: false,
        summary: {
          total_members: all.length,
          active_members: all.filter((m) => m.status === "ACTIVE").length,
          newcomers: all.filter((m) => m.status === "NEWCOMER").length,
          households: 0,
          groups: 0,
        },
        pagination: {
          page,
          page_size: pageSize,
          total: filtered.length,
        },
        members: slice,
      };
    },

    async getMemberDetail(memberId): Promise<MemberDetail> {
      const list = cached.length > 0 ? cached : await loadAll();
      const found = list.find((m) => m.id === memberId);
      if (!found) throw new Error("해당 교적 정보를 찾을 수 없습니다.");
      return {
        ...found,
        birth_date: null,
        address: "",
        note: "",
        households: [],
        groups: [],
        departments: [],
        histories: [],
      };
    },

    createMember: writeDisabled,
    stageImport: writeDisabled,
    applyImport: writeDisabled,
    async listAttendance() {
      return [];
    },
    createAttendance: writeDisabled,
    async listPastoralCare() {
      return [];
    },
    createPastoralCare: writeDisabled,
    async listHouseholds() {
      return [];
    },
    async listGroups() {
      return [];
    },
  };
}
