import type {
  ApprovalSummaryItem,
  DashboardResponse,
  DocumentSubmissionItem,
  DocumentTemplateItem,
  MeResponse,
  OfficeDocumentItem,
  StorageFolderItem,
  TemplateSchemaJson,
} from "../types/workspace";
import { buildBoundOfficeBinary, resolveFieldBindings } from "../adapters/office/templateBinder";

const STORAGE_KEY = "church_workspace_standalone_v1";

interface StoredUser {
  id: number;
  username: string;
  password: string;
  display_name: string;
  email: string;
  roles: string[];
}

interface StandaloneState {
  currentUserId: number | null;
  users: StoredUser[];
  documents: OfficeDocumentItem[];
  textContents: Record<number, string>;
  templates: DocumentTemplateItem[];
  submissions: DocumentSubmissionItem[];
  approvals: {
    inbox: ApprovalSummaryItem[];
    my_documents: ApprovalSummaryItem[];
    received: ApprovalSummaryItem[];
    completed: ApprovalSummaryItem[];
    rejected: ApprovalSummaryItem[];
  };
  sermons: Array<{
    id: number;
    sermon_date: string;
    service_type: string;
    title: string;
    preacher: string;
    scripture: string;
    series: string;
    key_message: string;
    summary: string;
    small_group_questions: string;
  }>;
  services: Array<{
    id: number;
    service_date: string;
    service_name: string;
    theme: string;
    sermon: { id: number; title: string; preacher: string; scripture: string; key_message: string } | null;
    order_items: Array<{ order: number; category: string; title: string; assignee: string }>;
    hymns: Array<{ title: string; hymn_number?: string }>;
    bulletin_notes: string;
  }>;
  bulletins: Array<{
    id: number;
    service_date: string;
    service_type: string;
    title: string;
    status: string;
    status_label: string;
    sermon_title: string;
    preacher: string;
    scripture: string;
    video_url: string;
    public_html: string;
    public_path: string;
  }>;
  sections: Array<{
    id: number;
    section_type: string;
    title: string;
    subtitle: string;
    body: string;
    display_order: number;
    is_published: boolean;
  }>;
  socialPosts: Array<{
    id: number;
    provider: string;
    provider_label: string;
    title: string;
    external_url: string;
    embed_id: string;
    thumbnail_url: string;
    published_at: string;
  }>;
  meetings: Array<{
    id: number;
    title: string;
    meeting_type: string;
    meeting_type_label: string;
    provider: string;
    join_url: string;
    start_at: string;
    agenda: string;
    department: { id: number; name: string } | null;
    host: string;
  }>;
  folders: StorageFolderItem[];
  notifications: Array<{
    id: number;
    category: string;
    category_label: string;
    title: string;
    message: string;
    link_url: string;
    is_read: boolean;
    created_at: string;
  }>;
}

// 바이너리 파일(HWPX/DOCX/XLSX/PPTX/PDF)은 IndexedDB에 영속 저장하여 새 브라우저 탭 간 공유
const binaryStore = new Map<number, Uint8Array>();
const IDB_NAME = "church_workspace_binaries_v1";
const IDB_STORE = "files";

function openBinaryDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function setBinary(docId: number, bytes: Uint8Array): Promise<void> {
  const copy = new Uint8Array(bytes);
  binaryStore.set(docId, copy);
  const db = await openBinaryDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(copy, docId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function getBinary(docId: number): Promise<Uint8Array | null> {
  const cached = binaryStore.get(docId);
  if (cached) return cached;
  const db = await openBinaryDb();
  if (!db) return null;
  return new Promise<Uint8Array | null>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(docId);
      req.onsuccess = () => {
        const res = req.result;
        if (res instanceof Uint8Array) {
          binaryStore.set(docId, res);
          resolve(res);
        } else if (res instanceof ArrayBuffer) {
          const u8 = new Uint8Array(res);
          binaryStore.set(docId, u8);
          resolve(u8);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function deleteBinary(docId: number): Promise<void> {
  binaryStore.delete(docId);
  const db = await openBinaryDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(docId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function createInitialState(): StandaloneState {
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);
  return {
    currentUserId: null,
    users: [
      {
        id: 1,
        username: "admin",
        password: "1234",
        display_name: "관리자 (체험계정)",
        email: "admin@saenuree3.org",
        roles: ["SYSTEM_ADMIN", "PASTOR", "CHAIR"],
      },
    ],
    documents: [
      {
        id: 101,
        title: "2026년 12월 주일예배 설교 초안",
        doc_type: "MD",
        doc_type_label: "Markdown",
        mime_type: "text/markdown",
        visibility: "PRIVATE",
        visibility_label: "개인 문서",
        created_by: { id: 1, username: "admin", display_name: "관리자 (체험계정)" },
        department: { id: 1, name: "예배위원회", code: "worship" },
        storage_provider: "local",
        storage_folder_id: null,
        file_size: 128,
        content_sha256: "standalone-demo-sha256-101",
        remote_etag: "etag-101-v1",
        sync_status: "SYNCED",
        version: 1,
        is_starred: true,
        approval_document_id: null,
        last_opened_at: nowIso,
        created_at: nowIso,
        updated_at: nowIso,
      },
    ],
    textContents: {
      101: "# 은혜 위에 은혜 (요한복음 1:16)\n\n프론트엔드 단독 모드에서 작성된 샘플 설교 초안입니다.\n자유롭게 수정하고 저장해 보세요.",
    },
    templates: [
      {
        id: 1,
        name: "행사 결과 보고서",
        slug: "event-report",
        category: "EVENT",
        category_label: "행사/보고",
        doc_type: "HWPX",
        description: "행사 종료 후 참여 인원, 예산 대비 지출, 결과를 기록하고 전자결재에 상신하는 공식 양식입니다.",
        visibility: "OFFICIAL",
        requires_approval: true,
        department: null,
        version_count: 1,
        updated_at: nowIso,
        latest_version: {
          id: 1,
          version_number: 1,
          source_file_id: "",
          source_file_name: "",
          is_published: true,
          created_at: nowIso,
          schema_json: {
            type: "object",
            required: ["event_name", "department_name", "event_date", "participants", "expense"],
            properties: {
              event_name: { type: "string", title: "행사명", "x-widget": "text" },
              department_name: { type: "string", title: "담당 부서", "x-widget": "text" },
              event_date: { type: "string", format: "date", title: "행사 일자", "x-normalize": "event_date" },
              participants: { type: "integer", title: "참여 인원(명)", minimum: 0, "x-normalize": "participant_count" },
              budget: { type: "integer", title: "예산(원)", minimum: 0, "x-widget": "currency" },
              expense: { type: "integer", title: "실제 지출(원)", minimum: 0, "x-widget": "currency", "x-normalize": "amount_krw" },
              result: { type: "string", title: "행사 결과 및 평가", "x-widget": "textarea" },
            },
          },
          bindings_json: {
            event_name: { target: "행사명", kind: "hwp_field" },
            department_name: { target: "담당부서", kind: "hwp_field" },
            event_date: { target: "행사일자", kind: "hwp_field" },
            participants: { target: "참여인원", kind: "hwp_field" },
            expense: { target: "지출액", kind: "hwp_field", format: "currency_krw" },
          },
        },
      },
      {
        id: 2,
        name: "설교 원고",
        slug: "sermon-manuscript",
        category: "SERMON",
        category_label: "설교",
        doc_type: "HWPX",
        description: "주일·수요·금요 예배 설교 일자, 본문, 핵심 메시지 및 원고를 표준 서식으로 작성합니다.",
        visibility: "OFFICIAL",
        requires_approval: false,
        department: null,
        version_count: 1,
        updated_at: nowIso,
        latest_version: {
          id: 2,
          version_number: 1,
          source_file_id: "",
          source_file_name: "",
          is_published: true,
          created_at: nowIso,
          schema_json: {
            type: "object",
            required: ["sermon_date", "sermon_title", "preacher", "scripture"],
            properties: {
              sermon_date: { type: "string", format: "date", title: "설교 일자", "x-normalize": "event_date" },
              sermon_title: { type: "string", title: "설교 제목", "x-widget": "text" },
              preacher: { type: "string", title: "설교자", "x-widget": "text" },
              scripture: { type: "string", title: "성경 본문", "x-widget": "text" },
              key_message: { type: "string", title: "핵심 메시지", "x-widget": "textarea" },
            },
          },
          bindings_json: {
            sermon_date: { target: "설교일자", kind: "hwp_field" },
            sermon_title: { target: "설교제목", kind: "hwp_field" },
            preacher: { target: "설교자", kind: "hwp_field" },
            scripture: { target: "성경본문", kind: "hwp_field" },
          },
        },
      },
      {
        id: 3,
        name: "지출결의서 (DOCX Content Control)",
        slug: "expense-voucher-docx",
        category: "FINANCE",
        category_label: "재정/결의",
        doc_type: "DOCX",
        description: "Content Control 태그에 부서·항목·지출금액을 자동 바인딩하여 BetterOffice DOCX에서 바로 편집·결재 상신합니다.",
        visibility: "OFFICIAL",
        requires_approval: true,
        department: null,
        version_count: 1,
        updated_at: nowIso,
        latest_version: {
          id: 3,
          version_number: 1,
          source_file_id: "",
          source_file_name: "",
          is_published: true,
          created_at: nowIso,
          schema_json: {
            type: "object",
            required: ["voucher_title", "event_date", "department_name", "expense"],
            properties: {
              voucher_title: { type: "string", title: "지출 건명", "x-widget": "text" },
              event_date: { type: "string", format: "date", title: "지출 일자", "x-normalize": "event_date" },
              department_name: { type: "string", title: "청구 부서", "x-widget": "text" },
              expense: { type: "integer", title: "청구 금액(원)", minimum: 0, "x-widget": "currency", "x-normalize": "amount_krw" },
              memo: { type: "string", title: "지출 상세 내역", "x-widget": "textarea" },
            },
          },
          bindings_json: {
            voucher_title: { target: "cc_voucher_title", kind: "docx_content_control" },
            event_date: { target: "cc_expense_date", kind: "docx_content_control" },
            department_name: { target: "cc_department", kind: "docx_content_control" },
            expense: { target: "cc_amount_krw", kind: "docx_content_control", format: "currency_krw" },
            memo: { target: "cc_memo", kind: "docx_content_control" },
          },
        },
      },
      {
        id: 4,
        name: "부서 예산·결산표 (XLSX Named Range)",
        slug: "dept-budget-xlsx",
        category: "FINANCE",
        category_label: "재정/결의",
        doc_type: "XLSX",
        description: "Excel Named Range(Defined Names)와 셀 주소에 예산·집행액을 자동 기록하여 BetterOffice XLSX에서 수식·집계합니다.",
        visibility: "OFFICIAL",
        requires_approval: true,
        department: null,
        version_count: 1,
        updated_at: nowIso,
        latest_version: {
          id: 4,
          version_number: 1,
          source_file_id: "",
          source_file_name: "",
          is_published: true,
          created_at: nowIso,
          schema_json: {
            type: "object",
            required: ["budget_title", "event_date", "budget", "expense"],
            properties: {
              budget_title: { type: "string", title: "예산안 제목", "x-widget": "text" },
              event_date: { type: "string", format: "date", title: "기준 일자", "x-normalize": "event_date" },
              budget: { type: "integer", title: "편성 예산(원)", minimum: 0, "x-widget": "currency" },
              expense: { type: "integer", title: "집행 금액(원)", minimum: 0, "x-widget": "currency", "x-normalize": "amount_krw" },
              participants: { type: "integer", title: "대상 인원(명)", minimum: 0, "x-normalize": "participant_count" },
            },
          },
          bindings_json: {
            budget_title: { target: "BudgetTitle", kind: "xlsx_named_range" },
            event_date: { target: "BaseDate", kind: "xlsx_named_range" },
            budget: { target: "PlannedBudget", kind: "xlsx_named_range", format: "currency_krw" },
            expense: { target: "ActualExpense", kind: "xlsx_named_range", format: "currency_krw" },
            participants: { target: "TargetParticipants", kind: "xlsx_named_range" },
          },
        },
      },
    ],
    submissions: [
      {
        id: 1,
        title: "2026 가을 청년부 수련회 결과 보고서",
        status: "APPROVED",
        status_label: "승인완료",
        template_id: 1,
        template_name: "행사 결과 보고서",
        template_slug: "event-report",
        template_version_id: 1,
        template_version_number: 1,
        doc_type: "HWPX",
        requires_approval: true,
        created_by: { id: 1, username: "admin", display_name: "관리자 (체험계정)" },
        department: { id: 2, name: "청년부" },
        data_json: {
          event_name: "2026 가을 청년부 수련회",
          department_name: "청년부",
          event_date: today,
          participants: 48,
          expense: 1650000,
        },
        event_date: today,
        amount_krw: 1650000,
        participant_count: 48,
        office_document_id: 101,
        approval_document_id: 501,
        field_bindings: { 행사명: "2026 가을 청년부 수련회", 지출액: "1,650,000원" },
        created_at: nowIso,
        updated_at: nowIso,
      },
    ],
    approvals: {
      inbox: [
        {
          id: 502,
          title: "성탄절 칸타타 악보 및 행사비 지출결의",
          status: "IN_PROGRESS",
          status_label: "진행중",
          created_by: "예배위원회",
          updated_at: nowIso,
        },
      ],
      my_documents: [
        {
          id: 501,
          title: "2026 가을 청년부 수련회 결과 보고서",
          status: "COMPLETED",
          status_label: "완료",
          created_by: "관리자 (체험계정)",
          updated_at: nowIso,
        },
      ],
      received: [],
      completed: [
        {
          id: 501,
          title: "2026 가을 청년부 수련회 결과 보고서",
          status: "COMPLETED",
          status_label: "완료",
          created_by: "관리자 (체험계정)",
          updated_at: nowIso,
        },
      ],
      rejected: [],
    },
    sermons: [
      {
        id: 1,
        sermon_date: today,
        service_type: "주일예배",
        title: "은혜 위에 은혜",
        preacher: "담임목사",
        scripture: "요한복음 1:16",
        series: "대림절 말씀 시리즈",
        key_message: "우리가 다 그의 충만한 데서 받으니 은혜 위에 은혜러라",
        summary: "",
        small_group_questions: "",
      },
    ],
    services: [
      {
        id: 1,
        service_date: today,
        service_name: "주일 2부 예배",
        theme: "감사와 은혜",
        sermon: {
          id: 1,
          title: "은혜 위에 은혜",
          preacher: "담임목사",
          scripture: "요한복음 1:16",
          key_message: "우리가 다 그의 충만한 데서 받으니 은혜 위에 은혜러라",
        },
        order_items: [
          { order: 1, category: "예배부름", title: "개회 찬송 및 묵도", assignee: "인도자" },
          { order: 2, category: "찬양", title: "경배와 찬양", assignee: "찬양팀" },
          { order: 3, category: "기도", title: "대표 기도", assignee: "장로" },
          { order: 4, category: "말씀", title: "은혜 위에 은혜", assignee: "담임목사" },
          { order: 5, category: "축도", title: "봉헌 기도 및 축도", assignee: "담임목사" },
        ],
        hymns: [{ title: "찬송가 305장 나 같은 죄인 살리신" }],
        bulletin_notes: "예배 후 친교실에서 점심 교제가 있습니다.",
      },
    ],
    bulletins: [
      {
        id: 1,
        service_date: today,
        service_type: "주일예배",
        title: `${today} 새누리3교회 주일 전자주보`,
        status: "PUBLISHED",
        status_label: "발행됨",
        sermon_title: "은혜 위에 은혜",
        preacher: "담임목사",
        scripture: "요한복음 1:16",
        video_url: "",
        public_html: `<article class="church-bulletin"><h2>말씀</h2><h3>은혜 위에 은혜</h3><p>요한복음 1:16 · 담임목사</p><h2>예배 순서</h2><ol><li>개회 찬송 및 묵도</li><li>경배와 찬양</li><li>대표 기도</li><li>설교: 은혜 위에 은혜</li><li>봉헌 및 축도</li></ol><h2>교회 소식</h2><ul><li>예배 후 친교실에서 따뜻한 점심 교제가 있습니다.</li><li>다음 주 토요일 오전 10시 교회 대청소가 진행됩니다.</li></ul></article>`,
        public_path: `/bulletin/${today}`,
      },
    ],
    sections: [
      {
        id: 1,
        section_type: "HERO",
        title: "새누리3교회에 오신 것을 환영합니다",
        subtitle: "말씀과 기도로 세상을 섬기는 건강한 공동체",
        body: "매주 주일예배 전자주보, 설교 영상, 사역 소식을 웹과 모바일에서 편리하게 확인하세요.",
        display_order: 1,
        is_published: true,
      },
      {
        id: 2,
        section_type: "WORSHIP_TIMES",
        title: "예배 시간 안내",
        subtitle: "함께 모여 하나님을 예배합니다",
        body: "주일예배: 주일 오전 11:00\n수요예배: 수요일 오후 7:30\n금요기도회: 금요일 오후 8:30",
        display_order: 2,
        is_published: true,
      },
    ],
    socialPosts: [
      {
        id: 1,
        provider: "youtube",
        provider_label: "YouTube",
        title: "[주일설교] 은혜 위에 은혜 (요한복음 1:16)",
        external_url: "https://www.youtube.com/watch?v=M7lc1UVf-VE",
        embed_id: "M7lc1UVf-VE",
        thumbnail_url: "",
        published_at: nowIso,
      },
      {
        id: 2,
        provider: "instagram",
        provider_label: "Instagram",
        title: "청년부 가을 수련회 은혜의 현장 스케치",
        external_url: "https://www.instagram.com/",
        embed_id: "",
        thumbnail_url: "",
        published_at: nowIso,
      },
    ],
    meetings: [
      {
        id: 1,
        title: "예배위원회 정기 온라인 회의",
        meeting_type: "COMMITTEE",
        meeting_type_label: "위원회 회의",
        provider: "whaleon",
        join_url: "https://whaleon.us/r/saenuree3-worship",
        start_at: nowIso,
        agenda: "성탄 주일 예배 순서 및 전자주보 최종 점검",
        department: { id: 1, name: "예배위원회" },
        host: "관리자 (체험계정)",
      },
    ],
    folders: [
      {
        id: 1,
        name: "내 로컬 문서함",
        purpose: "PERSONAL_DEFAULT",
        purpose_label: "개인 기본 폴더",
        provider: "local",
        external_folder_id: "local_default",
        folder_path: "/local/documents",
        department_id: null,
        department_name: null,
        is_default: true,
      },
    ],
    notifications: [
      {
        id: 1,
        category: "BULLETIN_PUBLISHED",
        category_label: "전자주보 발행",
        title: "이번 주 전자주보가 발행되었습니다.",
        message: "공개 홈페이지에서 전자주보와 QR코드를 확인하세요.",
        link_url: `/bulletin/${today}`,
        is_read: false,
        created_at: nowIso,
      },
    ],
  };
}

function loadState(): StandaloneState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as StandaloneState;
  } catch {
    // ignore
  }
  const init = createInitialState();
  saveState(init);
  return init;
}

function saveState(state: StandaloneState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

function currentUser(state: StandaloneState): StoredUser | null {
  if (!state.currentUserId) return null;
  return state.users.find((u) => u.id === state.currentUserId) || null;
}

function buildMeResponse(state: StandaloneState): MeResponse {
  const user = currentUser(state);
  return {
    authenticated: Boolean(user),
    csrf_token: "standalone-csrf",
    church: { id: 1, name: "새누리3교회", slug: "saenuree3" },
    user: user
      ? {
          id: user.id,
          username: user.username,
          email: user.email,
          display_name: user.display_name,
          is_superuser: user.roles.includes("SYSTEM_ADMIN"),
          groups: user.roles.includes("CHAIR") ? ["CHAIR"] : [],
          roles: user.roles,
          departments: [
            { department_id: 1, department__name: "예배위원회", department__code: "worship", role: "CHAIR", is_primary: true },
            { department_id: 2, department__name: "청년부", department__code: "youth", role: "PASTOR", is_primary: false },
          ],
        }
      : null,
  };
}

function extractYoutubeId(url: string): string {
  try {
    const u = new URL(url);
    if (u.hostname.includes("youtu.be")) return u.pathname.replace("/", "").slice(0, 11);
    return u.searchParams.get("v") || "";
  } catch {
    return "";
  }
}

export const standaloneApi = {
  linkPilotSubmission(id: number, approvalId: number) {
    const state = loadState();
    const sub = state.submissions.find(s => s.id === id && s.created_by.id === state.currentUserId);
    if (!sub) return;
    sub.status = "SUBMITTED";
    sub.status_label = "제출됨";
    sub.approval_document_id = approvalId;
    sub.pilot_approval = true;
    saveState(state);
  },

  updatePilotSubmissions(docs: { id: number; status: string }[]) {
    const state = loadState();
    let changed = false;
    for (const sub of state.submissions) {
      if (!sub.pilot_approval || sub.created_by.id !== state.currentUserId || sub.status !== "SUBMITTED") continue;
      const doc = docs.find(d => d.id === sub.approval_document_id);
      if (!doc || doc.status === "IN_PROGRESS") continue;
      sub.status = doc.status === "COMPLETED" ? "APPROVED" : "REJECTED";
      sub.status_label = doc.status === "COMPLETED" ? "승인완료" : "반려됨";
      changed = true;
    }
    if (changed) saveState(state);
  },

  async me(): Promise<MeResponse> {
    return buildMeResponse(loadState());
  },

  async login(username: string, password: string): Promise<MeResponse> {
    const state = loadState();
    const found = state.users.find(
      (u) => u.username === username.trim() && u.password === password
    );
    if (!found) {
      throw new Error("아이디 또는 비밀번호가 올바르지 않습니다. (체험계정: admin / 1234)");
    }
    state.currentUserId = found.id;
    saveState(state);
    return buildMeResponse(state);
  },

  async signup(payload: {
    username: string;
    fullName: string;
    email: string;
    password: string;
  }): Promise<MeResponse> {
    const state = loadState();
    const uname = payload.username.trim();
    if (!uname || !payload.password) {
      throw new Error("아이디와 비밀번호는 필수입니다.");
    }
    if (state.users.some((u) => u.username === uname)) {
      throw new Error("이미 사용 중인 아이디입니다.");
    }
    const nextId = Math.max(0, ...state.users.map((u) => u.id)) + 1;
    state.users.push({
      id: nextId,
      username: uname,
      password: payload.password,
      display_name: payload.fullName.trim() || uname,
      email: payload.email.trim(),
      roles: ["MEMBER", "MINISTER"],
    });
    state.currentUserId = nextId;
    saveState(state);
    return buildMeResponse(state);
  },

  async logout(): Promise<void> {
    const state = loadState();
    state.currentUserId = null;
    saveState(state);
  },

  async dashboard(): Promise<DashboardResponse> {
    const state = loadState();
    return {
      recent_documents: state.documents.slice(0, 8),
      starred_documents: state.documents.filter((d) => d.is_starred).slice(0, 5),
      document_counts: {
        total: state.documents.length,
        mine: state.documents.length,
        department: state.documents.filter((d) => d.visibility === "DEPARTMENT").length,
        official: state.documents.filter((d) => d.visibility === "OFFICIAL").length,
      },
      approvals: {
        inbox_count: state.approvals.inbox.length,
        my_docs_count: state.approvals.my_documents.length,
        received_count: state.approvals.received.length,
        completed_count: state.approvals.completed.length,
        rejected_count: state.approvals.rejected.length,
        pending_items: state.approvals.inbox,
      },
      storage: {
        google_drive_oauth_configured: false,
        google_drive_status: "DISCONNECTED",
        google_drive_email: "",
        default_provider: "local",
      },
    };
  },

  async listDocuments(params: { scope?: string; doc_type?: string; q?: string } = {}) {
    const state = loadState();
    let docs = [...state.documents];
    if (params.doc_type) {
      const types = params.doc_type.split(",").map((t) => t.trim().toUpperCase());
      docs = docs.filter((d) => types.includes(d.doc_type));
    }
    if (params.q) {
      const q = params.q.toLowerCase();
      docs = docs.filter((d) => d.title.toLowerCase().includes(q));
    }
    return { documents: docs };
  },

  async createDocument(payload: {
    title: string;
    doc_type: string;
    visibility: string;
    content?: string;
  }) {
    const state = loadState();
    const user = currentUser(state) || state.users[0];
    const nextId = Math.max(100, ...state.documents.map((d) => d.id)) + 1;
    const nowIso = new Date().toISOString();
    const docType = (payload.doc_type || "MD").toUpperCase() as OfficeDocumentItem["doc_type"];
    const doc: OfficeDocumentItem = {
      id: nextId,
      title: payload.title.trim(),
      doc_type: docType,
      doc_type_label: docType,
      mime_type: "application/octet-stream",
      visibility: (payload.visibility as OfficeDocumentItem["visibility"]) || "PRIVATE",
      visibility_label: payload.visibility === "DEPARTMENT" ? "부서 문서" : "개인 문서",
      created_by: { id: user.id, username: user.username, display_name: user.display_name },
      department: null,
      storage_provider: "local",
      storage_folder_id: null,
      file_size: (payload.content || "").length,
      content_sha256: `local-${nextId}-v1`,
      remote_etag: `etag-${nextId}-v1`,
      sync_status: "SYNCED",
      version: 1,
      is_starred: false,
      approval_document_id: null,
      last_opened_at: nowIso,
      created_at: nowIso,
      updated_at: nowIso,
    };
    state.documents.unshift(doc);
    if (payload.content !== undefined) {
      state.textContents[nextId] = payload.content;
    }
    saveState(state);
    return { document: doc };
  },

  async uploadDocument(payload: { file: File; title?: string; visibility?: string }) {
    const name = payload.file.name;
    const ext = name.includes(".") ? name.split(".").pop()!.toUpperCase() : "TXT";
    const docType = ["HWP", "HWPX", "DOCX", "XLSX", "PPTX", "PDF", "HTML", "MD", "TXT"].includes(ext)
      ? ext
      : "TXT";
    const title = payload.title || name.replace(/\.[^.]+$/, "");
    const bytes = new Uint8Array(await payload.file.arrayBuffer());
    const text =
      docType === "MD" || docType === "TXT" || docType === "HTML"
        ? new TextDecoder().decode(bytes)
        : "";
    const created = await this.createDocument({
      title,
      doc_type: docType,
      visibility: payload.visibility || "PRIVATE",
      content: text,
    });
    await setBinary(created.document.id, bytes);
    return created;
  },

  async getDocument(id: number) {
    const state = loadState();
    const doc = state.documents.find((d) => d.id === id);
    if (!doc) throw new Error("문서를 찾을 수 없습니다.");
    return {
      document: doc,
      can_edit: true,
      text_content: state.textContents[id] ?? "",
      revisions: [],
    };
  },

  async getDocumentBytes(id: number) {
    const state = loadState();
    const doc = state.documents.find((d) => d.id === id);
    const bytes = await getBinary(id);
    if (bytes) {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      return { buffer: copy.buffer, etag: doc?.remote_etag || "" };
    }
    const txt = state.textContents[id] || "";
    const encoded = new TextEncoder().encode(txt);
    return { buffer: encoded.buffer, etag: doc?.remote_etag || "" };
  },

  async saveDocumentBytes(id: number, bytes: Uint8Array) {
    const state = loadState();
    const doc = state.documents.find((d) => d.id === id);
    if (!doc) throw new Error("문서를 찾을 수 없습니다.");
    await setBinary(id, bytes);
    doc.version += 1;
    doc.file_size = bytes.byteLength;
    doc.remote_etag = `etag-${id}-v${doc.version}`;
    doc.updated_at = new Date().toISOString();
    saveState(state);
    return { document: doc };
  },

  async updateDocument(id: number, payload: { title?: string; content?: string; is_starred?: boolean }) {
    const state = loadState();
    const doc = state.documents.find((d) => d.id === id);
    if (!doc) throw new Error("문서를 찾을 수 없습니다.");
    if (payload.title) doc.title = payload.title;
    if (payload.is_starred !== undefined) doc.is_starred = payload.is_starred;
    if (payload.content !== undefined) {
      state.textContents[id] = payload.content;
      doc.version += 1;
      doc.remote_etag = `etag-${id}-v${doc.version}`;
    }
    doc.updated_at = new Date().toISOString();
    saveState(state);
    return { document: doc };
  },

  async deleteDocument(id: number) {
    const state = loadState();
    const idx = state.documents.findIndex((d) => d.id === id);
    if (idx === -1) throw new Error("문서를 찾을 수 없습니다.");
    state.documents.splice(idx, 1);
    delete state.textContents[id];
    await deleteBinary(id);
    saveState(state);
    return { ok: true };
  },

  async approvalsSummary() {
    const state = loadState();
    return {
      ...state.approvals,
      legacy_links: {
        new_document: "#approvals-new",
        inbox: "#approvals-inbox",
        docs: "#approvals-docs",
        received: "#approvals-received",
        completed: "#approvals-completed",
        rejected: "#approvals-rejected",
      },
    };
  },

  async listStorageFolders() {
    return { folders: loadState().folders };
  },

  async createStorageFolder(payload: { name: string; external_folder_id: string; purpose: string; provider: string }) {
    const state = loadState();
    const folder: StorageFolderItem = {
      id: state.folders.length + 1,
      name: payload.name,
      purpose: payload.purpose,
      purpose_label: "개인 기본 폴더",
      provider: "local",
      external_folder_id: payload.external_folder_id,
      folder_path: `/local/${payload.name}`,
      department_id: null,
      department_name: null,
      is_default: true,
    };
    state.folders.push(folder);
    saveState(state);
    return folder;
  },

  async connectStorage() {
    return { ok: true };
  },

  async listTemplates() {
    return { can_manage: true, templates: loadState().templates };
  },

  async createTemplate(payload: {
    name: string;
    slug: string;
    category: string;
    doc_type: string;
    description: string;
    requires_approval: boolean;
    schema_json: TemplateSchemaJson;
    bindings_json: Record<string, { target: string; kind: string; format?: string }>;
  }) {
    const state = loadState();
    const nowIso = new Date().toISOString();
    const id = state.templates.length + 1;
    const tpl: DocumentTemplateItem = {
      id,
      name: payload.name,
      slug: payload.slug,
      category: payload.category,
      category_label: payload.category,
      doc_type: payload.doc_type as OfficeDocumentItem["doc_type"],
      description: payload.description,
      visibility: "OFFICIAL",
      requires_approval: payload.requires_approval,
      department: null,
      version_count: 1,
      updated_at: nowIso,
      latest_version: {
        id,
        version_number: 1,
        source_file_id: "",
        source_file_name: "",
        schema_json: payload.schema_json,
        bindings_json: payload.bindings_json,
        is_published: true,
        created_at: nowIso,
      },
    };
    state.templates.push(tpl);
    saveState(state);
    return { template: tpl };
  },

  async listSubmissions() {
    return { submissions: loadState().submissions };
  },

  async createSubmission(payload: { template_version_id: number; title?: string; data_json: Record<string, unknown> }) {
    const state = loadState();
    const user = currentUser(state) || state.users[0];
    const tpl = state.templates.find((t) => t.latest_version?.id === payload.template_version_id) || state.templates[0];
    const title =
      payload.title ||
      String(
        payload.data_json.event_name ||
          payload.data_json.sermon_title ||
          payload.data_json.voucher_title ||
          payload.data_json.budget_title ||
          tpl.name
      );
    const bindingsJson = tpl.latest_version?.bindings_json || {};
    const resolvedBindings = resolveFieldBindings(payload.data_json, bindingsJson);
    const boundOutput = await buildBoundOfficeBinary({
      docType: tpl.doc_type,
      templateName: tpl.name,
      documentTitle: title,
      churchName: "새누리3교회",
      schemaJson: tpl.latest_version?.schema_json || { type: "object", properties: {} },
      bindingsJson,
      dataJson: payload.data_json,
    });

    const createdDoc = await this.createDocument({
      title,
      doc_type: tpl.doc_type,
      visibility: "PRIVATE",
      content: boundOutput.textContent ?? JSON.stringify(payload.data_json, null, 2),
    });
    if (boundOutput.bytes) {
      await setBinary(createdDoc.document.id, boundOutput.bytes);
    }
    const nowIso = new Date().toISOString();
    const sub: DocumentSubmissionItem = {
      id: state.submissions.length + 1,
      title,
      status: "DRAFT",
      status_label: "임시저장",
      template_id: tpl.id,
      template_name: tpl.name,
      template_slug: tpl.slug,
      template_version_id: payload.template_version_id,
      template_version_number: 1,
      doc_type: tpl.doc_type,
      requires_approval: tpl.requires_approval,
      created_by: { id: user.id, username: user.username, display_name: user.display_name },
      department: { id: 1, name: "예배위원회" },
      data_json: payload.data_json,
      event_date: String(payload.data_json.event_date || payload.data_json.sermon_date || nowIso.slice(0, 10)),
      amount_krw: payload.data_json.expense ? Number(payload.data_json.expense) : null,
      participant_count: payload.data_json.participants ? Number(payload.data_json.participants) : null,
      office_document_id: createdDoc.document.id,
      approval_document_id: null,
      field_bindings: resolvedBindings,
      created_at: nowIso,
      updated_at: nowIso,
    };
    const fresh = loadState();
    const freshDoc = fresh.documents.find((d) => d.id === createdDoc.document.id);
    if (freshDoc) {
      if (boundOutput.bytes) {
        freshDoc.file_size = boundOutput.bytes.byteLength;
      }
      freshDoc.metadata_json = {
        template_id: tpl.id,
        template_version_id: payload.template_version_id,
        field_bindings: resolvedBindings,
      };
    }
    fresh.submissions.unshift(sub);
    saveState(fresh);
    return { submission: sub, office_document: freshDoc || createdDoc.document };
  },

  async userDirectory() {
    const state = loadState();
    return {
      users: state.users.map((u) => ({
        id: u.id,
        username: u.username,
        display_name: u.display_name,
        is_chair: u.roles.includes("CHAIR"),
      })),
    };
  },

  async submitSubmissionForApproval(submissionId: number, payload: { title?: string }) {
    const state = loadState();
    const sub = state.submissions.find((s) => s.id === submissionId);
    const approvalId = 600 + state.approvals.inbox.length + 1;
    const title = payload.title || sub?.title || "결재 문서";
    const nowIso = new Date().toISOString();
    if (sub) {
      sub.status = "SUBMITTED";
      sub.status_label = "제출됨";
      sub.approval_document_id = approvalId;
    }
    state.approvals.inbox.unshift({
      id: approvalId,
      title,
      status: "IN_PROGRESS",
      status_label: "진행중",
      created_by: currentUser(state)?.display_name || "관리자",
      updated_at: nowIso,
    });
    saveState(state);
    return {
      approval_document: { id: approvalId, title, status: "IN_PROGRESS", status_label: "진행중", detail_url: "#" },
      snapshot: null,
      submission_status: "SUBMITTED",
    };
  },

  async submitDocumentForApproval(docId: number, payload: { title?: string }) {
    const state = loadState();
    const doc = state.documents.find((d) => d.id === docId);
    const approvalId = 700 + state.approvals.inbox.length + 1;
    const title = payload.title || doc?.title || "오피스 결재 문서";
    state.approvals.inbox.unshift({
      id: approvalId,
      title,
      status: "IN_PROGRESS",
      status_label: "진행중",
      created_by: currentUser(state)?.display_name || "관리자",
      updated_at: new Date().toISOString(),
    });
    saveState(state);
    return {
      approval_document: { id: approvalId, title, status: "IN_PROGRESS", status_label: "진행중", detail_url: "#" },
      snapshot: { id: 1, version_number: 1, content_sha256: "local-snap", is_approval_snapshot: true },
    };
  },

  async actOnApproval(approvalId: number, action: "approve" | "reject" | "withdraw" | "redraft") {
    const state = loadState();
    const idx = state.approvals.inbox.findIndex((i) => i.id === approvalId);
    const item = idx >= 0 ? state.approvals.inbox.splice(idx, 1)[0] : null;
    const status = action === "approve" ? "COMPLETED" : "REJECTED";
    const label = action === "approve" ? "완료" : "반려";
    if (item) {
      const updated = { ...item, status, status_label: label };
      if (action === "approve") state.approvals.completed.unshift(updated);
      else state.approvals.rejected.unshift(updated);
    }
    const sub = state.submissions.find((s) => s.approval_document_id === approvalId);
    if (sub) {
      sub.status = action === "approve" ? "APPROVED" : "REJECTED";
      sub.status_label = action === "approve" ? "승인완료" : "반려됨";
    }
    saveState(state);
    return { approval_document: { id: approvalId, title: item?.title || "", status, status_label: label } };
  },

  async listSermons() {
    return { sermons: loadState().sermons };
  },

  async createSermon(payload: {
    sermon_date: string;
    service_type: string;
    title: string;
    preacher: string;
    scripture: string;
    series?: string;
    key_message?: string;
  }) {
    const state = loadState();
    state.sermons.unshift({
      id: state.sermons.length + 1,
      sermon_date: payload.sermon_date,
      service_type: payload.service_type,
      title: payload.title,
      preacher: payload.preacher,
      scripture: payload.scripture,
      series: payload.series || "",
      key_message: payload.key_message || "",
      summary: "",
      small_group_questions: "",
    });
    saveState(state);
    return { ok: true };
  },

  async listWorshipServices() {
    return { services: loadState().services };
  },

  async createWorshipService(payload: {
    service_date: string;
    service_name: string;
    theme?: string;
    sermon_id?: number | null;
    hymns?: Array<{ title: string }>;
    bulletin_notes?: string;
  }) {
    const state = loadState();
    const sermon = state.sermons.find((s) => s.id === payload.sermon_id) || null;
    state.services.unshift({
      id: state.services.length + 1,
      service_date: payload.service_date,
      service_name: payload.service_name,
      theme: payload.theme || "",
      sermon: sermon
        ? { id: sermon.id, title: sermon.title, preacher: sermon.preacher, scripture: sermon.scripture, key_message: sermon.key_message }
        : null,
      order_items: [
        { order: 1, category: "예배부름", title: "개회 찬송 및 묵도", assignee: "인도자" },
        { order: 2, category: "말씀", title: sermon?.title || "설교", assignee: sermon?.preacher || "담임목사" },
      ],
      hymns: payload.hymns || [],
      bulletin_notes: payload.bulletin_notes || "",
    });
    saveState(state);
    return { ok: true };
  },

  async getChurchAnalytics(params: { onlyApproved?: boolean } = {}) {
    const state = loadState();
    const filtered = params.onlyApproved === false
      ? state.submissions
      : state.submissions.filter((s) => s.status === "APPROVED");
    const totalParticipants = filtered.reduce((acc, s) => acc + (s.participant_count || 0), 0);
    const totalAmount = filtered.reduce((acc, s) => acc + (s.amount_krw || 0), 0);
    return {
      only_approved: params.onlyApproved !== false,
      summary: {
        submission_count: filtered.length,
        total_participants: totalParticipants,
        total_amount_krw: totalAmount,
      },
      by_department: filtered.length
        ? [{ department: "청년부", count: filtered.length, participants: totalParticipants, amount_krw: totalAmount }]
        : [],
      by_month: filtered.length
        ? [{ month: new Date().toISOString().slice(0, 7), count: filtered.length, participants: totalParticipants, amount_krw: totalAmount }]
        : [],
      items: filtered.map((s) => ({
        id: s.id,
        title: s.title,
        template_name: s.template_name,
        department: s.department?.name || "개인",
        status: s.status,
        status_label: s.status_label,
        event_date: s.event_date,
        participant_count: s.participant_count || 0,
        amount_krw: s.amount_krw || 0,
      })),
    };
  },

  async getOnlyOfficeConfig() {
    return { configured: false, detail: "프론트엔드 단독 모드에서는 브라우저 내장 편집기를 사용합니다." };
  },

  async publicHome() {
    const state = loadState();
    const published = state.bulletins.filter((b) => b.status === "PUBLISHED");
    return {
      church: { id: 1, name: "새누리3교회", slug: "saenuree3" },
      sections: state.sections.filter((s) => s.is_published),
      latest_bulletin: published[0] || null,
      social: {
        accounts: [],
        latest_feed: state.socialPosts,
        youtube: state.socialPosts.filter((p) => p.provider === "youtube"),
        instagram: state.socialPosts.filter((p) => p.provider === "instagram"),
      },
    };
  },

  async publicBulletinArchive() {
    const state = loadState();
    return { bulletins: state.bulletins.filter((b) => b.status === "PUBLISHED") };
  },

  async listBulletins() {
    return { can_manage: true, bulletins: loadState().bulletins };
  },

  async createBulletin(payload: {
    service_date: string;
    service_type: string;
    title: string;
    sermon_title?: string;
    preacher?: string;
    scripture?: string;
    announcements?: Array<{ title: string }>;
  }) {
    const state = loadState();
    const annList = (payload.announcements || []).map((a) => `<li>${a.title}</li>`).join("");
    state.bulletins.unshift({
      id: state.bulletins.length + 1,
      service_date: payload.service_date,
      service_type: payload.service_type,
      title: payload.title,
      status: "DRAFT",
      status_label: "초안",
      sermon_title: payload.sermon_title || "",
      preacher: payload.preacher || "",
      scripture: payload.scripture || "",
      video_url: "",
      public_html: `<article><h2>${payload.sermon_title || payload.title}</h2><p>${payload.scripture || ""} · ${payload.preacher || ""}</p><ul>${annList}</ul></article>`,
      public_path: `/bulletin/${payload.service_date}`,
    });
    saveState(state);
    return { ok: true };
  },

  async transitionBulletin(bulletinId: number, status: string) {
    const state = loadState();
    const b = state.bulletins.find((x) => x.id === bulletinId);
    if (b) {
      b.status = status;
      b.status_label = status === "PUBLISHED" ? "발행됨" : status;
    }
    saveState(state);
    return { ok: true };
  },

  async listCmsSections() {
    return { can_manage: true, sections: loadState().sections };
  },

  async createCmsSection(payload: { section_type: string; title: string; subtitle?: string; body?: string }) {
    const state = loadState();
    state.sections.push({
      id: state.sections.length + 1,
      section_type: payload.section_type,
      title: payload.title,
      subtitle: payload.subtitle || "",
      body: payload.body || "",
      display_order: state.sections.length + 1,
      is_published: true,
    });
    saveState(state);
    return { ok: true };
  },

  async listSocialPosts() {
    return { can_manage: true, posts: loadState().socialPosts };
  },

  async createSocialPost(payload: { provider: string; title: string; external_url: string }) {
    const state = loadState();
    const embedId = payload.provider === "youtube" ? extractYoutubeId(payload.external_url) : "";
    state.socialPosts.unshift({
      id: state.socialPosts.length + 1,
      provider: payload.provider,
      provider_label: payload.provider === "youtube" ? "YouTube" : "Instagram",
      title: payload.title,
      external_url: payload.external_url,
      embed_id: embedId,
      thumbnail_url: "",
      published_at: new Date().toISOString(),
    });
    saveState(state);
    return { ok: true };
  },

  async meetingCapabilities() {
    return {
      capabilities: {
        provider: "whaleon",
        display_name: "네이버 웨일온",
        supports_join_link: true,
        supports_auto_create: false,
        supports_iframe_embed: false,
        supports_attendance_api: false,
      },
    };
  },

  async listMeetings() {
    return { meetings: loadState().meetings };
  },

  async createMeeting(payload: { title: string; meeting_type: string; start_at: string; join_url: string; agenda?: string }) {
    const state = loadState();
    state.meetings.unshift({
      id: state.meetings.length + 1,
      title: payload.title,
      meeting_type: payload.meeting_type,
      meeting_type_label: payload.meeting_type,
      provider: "whaleon",
      join_url: payload.join_url,
      start_at: payload.start_at,
      agenda: payload.agenda || "",
      department: { id: 1, name: "예배위원회" },
      host: currentUser(state)?.display_name || "관리자",
    });
    saveState(state);
    return { ok: true };
  },

  async listNotifications() {
    const state = loadState();
    return {
      unread_count: state.notifications.filter((n) => !n.is_read).length,
      notifications: state.notifications,
    };
  },

  async markNotificationsRead() {
    const state = loadState();
    state.notifications.forEach((n) => {
      n.is_read = true;
    });
    saveState(state);
    return { ok: true };
  },
};
