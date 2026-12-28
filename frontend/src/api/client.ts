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

let cachedCsrfToken = "";

function getCookie(name: string): string {
  const match = document.cookie.match(new RegExp(`(^| )${name}=([^;]+)`));
  return match ? decodeURIComponent(match[2]) : "";
}

export const getCsrfToken = () => getCookie("csrftoken") || cachedCsrfToken;

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || "GET").toUpperCase();
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> | undefined),
  };

  if (method !== "GET" && method !== "HEAD") {
    if (!(init.body instanceof FormData)) headers["Content-Type"] ??= "application/json";
    headers["X-CSRFToken"] = getCookie("csrftoken") || cachedCsrfToken;
  }

  const res = await fetch(path, {
    signal: AbortSignal.timeout(90000),
    credentials: "include",
    ...init,
    headers,
  }).catch(() => { throw new Error("서버 연결에 실패했습니다. 다시 시도해 주세요."); });

  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    throw new Error("서버 응답을 확인할 수 없습니다. 다시 시도해 주세요.");
  }

  if (res.status >= 500) throw new Error("서버가 요청을 처리할 수 없습니다. 잠시 후 다시 시도해 주세요.");
  if (!res.ok) {
    let message = `요청 실패 (${res.status})`;
    try {
      const err = await res.json();
      if (err.detail) message = err.detail;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export const workspaceApi = {
  async me(): Promise<MeResponse> {
    const data = await apiRequest<MeResponse>("/api/v1/me/");
    if (data.csrf_token) cachedCsrfToken = data.csrf_token;
    return data;
  },

  async login(username: string, password: string): Promise<MeResponse> {
    const data = await apiRequest<MeResponse>("/api/v1/auth/login/", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
    if (data.csrf_token) cachedCsrfToken = data.csrf_token;
    return data;
  },

  signup(payload: { username: string; fullName: string; email: string; password: string; passwordConfirm: string }) {
    return apiRequest<{ok: boolean}>("/api/v1/auth/signup/", {
      method: "POST",
      body: JSON.stringify({
        username: payload.username, full_name: payload.fullName, email: payload.email,
        password1: payload.password, password2: payload.passwordConfirm,
      }),
    });
  },

  async logout(): Promise<void> {
    await apiRequest("/api/v1/auth/logout/", { method: "POST" });
  },

  dashboard(): Promise<DashboardResponse> {
    return apiRequest<DashboardResponse>("/api/v1/dashboard/");
  },

  listDocuments(params: { scope?: string; doc_type?: string; q?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.scope) qs.set("scope", params.scope);
    if (params.doc_type) qs.set("doc_type", params.doc_type);
    if (params.q) qs.set("q", params.q);
    return apiRequest<{ documents: OfficeDocumentItem[] }>(`/api/v1/documents/?${qs.toString()}`);
  },

  createDocument(payload: {
    title: string;
    doc_type: string;
    visibility: string;
    department_id?: number | null;
    content?: string;
  }) {
    return apiRequest<{ document: OfficeDocumentItem }>("/api/v1/documents/", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getDocument(id: number) {
    return apiRequest<{
      document: OfficeDocumentItem;
      can_edit: boolean;
      text_content: string | null;
      revisions: Array<{
        version_number: number;
        content_sha256: string;
        file_size: number;
        note: string;
        created_at: string;
      }>;
    }>(`/api/v1/documents/${id}/`);
  },

  updateDocument(
    id: number,
    payload: {
      title?: string;
      content?: string;
      is_starred?: boolean;
      expected_etag?: string;
      note?: string;
    }
  ) {
    return apiRequest<{ document: OfficeDocumentItem }>(`/api/v1/documents/${id}/`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  deleteDocument(id: number) {
    return apiRequest<{ ok: boolean }>(`/api/v1/documents/${id}/`, {
      method: "DELETE",
    });
  },

  async uploadDocument(payload: {
    file: File;
    title?: string;
    visibility?: string;
    department_id?: number | null;
  }): Promise<{ document: OfficeDocumentItem }> {
    const form = new FormData();
    form.append("file", payload.file);
    if (payload.title) form.append("title", payload.title);
    if (payload.visibility) form.append("visibility", payload.visibility);
    if (payload.department_id) form.append("department_id", String(payload.department_id));

    const res = await fetch("/api/v1/documents/upload/", {
      method: "POST",
      credentials: "include",
      headers: { "X-CSRFToken": getCookie("csrftoken") || cachedCsrfToken },
      body: form,
    });
    if (!res.ok) throw new Error(`업로드 실패 (${res.status})`);
    return res.json() as Promise<{ document: OfficeDocumentItem }>;
  },

  async getDocumentBytes(id: number): Promise<{ buffer: ArrayBuffer; etag: string }> {
    const res = await fetch(`/api/v1/documents/${id}/content/`, {
      credentials: "include",
    });
    if (!res.ok) throw new Error(`문서 바이너리 로드 실패 (${res.status})`);
    return { buffer: await res.arrayBuffer(), etag: res.headers.get("ETag") || "" };
  },

  async saveDocumentBytes(
    id: number,
    bytes: Uint8Array,
    options: { expectedEtag?: string; note?: string } = {}
  ): Promise<{ document: OfficeDocumentItem }> {
    const headers: Record<string, string> = {
      "Content-Type": "application/octet-stream",
      "X-CSRFToken": getCookie("csrftoken") || cachedCsrfToken,
    };
    if (options.expectedEtag) headers["X-Expected-ETag"] = options.expectedEtag;
    if (options.note) headers["X-Save-Note"] = encodeURIComponent(options.note);

    const payloadBytes = new Uint8Array(bytes.byteLength);
    payloadBytes.set(bytes);
    const res = await fetch(`/api/v1/documents/${id}/content/`, {
      method: "PUT",
      credentials: "include",
      headers,
      body: new Blob([payloadBytes], { type: "application/octet-stream" }),
    });
    if (!res.ok) throw new Error(`저장 실패 (${res.status})`);
    return res.json() as Promise<{ document: OfficeDocumentItem }>;
  },

  approvalsSummary() {
    return apiRequest<{
      inbox: ApprovalSummaryItem[];
      my_documents: ApprovalSummaryItem[];
      received: ApprovalSummaryItem[];
      completed: ApprovalSummaryItem[];
      rejected: ApprovalSummaryItem[];
      legacy_links: Record<string, string>;
    }>("/api/v1/approvals/summary/");
  },

  listStorageFolders() {
    return apiRequest<{ folders: StorageFolderItem[] }>("/api/v1/storage/folders/");
  },

  createStorageFolder(payload: {
    name: string;
    external_folder_id: string;
    purpose: string;
    provider: string;
    folder_path?: string;
  }) {
    return apiRequest<StorageFolderItem>("/api/v1/storage/folders/", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  connectStorage(payload: {
    action: "connect" | "disconnect";
    provider: string;
    ownership?: string;
    account_email?: string;
  }) {
    return apiRequest("/api/v1/storage/connections/", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  listTemplates() {
    return apiRequest<{ can_manage: boolean; templates: DocumentTemplateItem[] }>("/api/v1/templates/");
  },

  createTemplate(payload: {
    name: string;
    slug: string;
    category: string;
    doc_type: string;
    description: string;
    requires_approval: boolean;
    schema_json: TemplateSchemaJson;
    bindings_json: Record<string, { target: string; kind: string; format?: string }>;
  }) {
    return apiRequest<{ template: DocumentTemplateItem }>("/api/v1/templates/", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  listSubmissions(params: { template_id?: number; q?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.template_id) qs.set("template_id", String(params.template_id));
    if (params.q) qs.set("q", params.q);
    return apiRequest<{ submissions: DocumentSubmissionItem[] }>(`/api/v1/submissions/?${qs.toString()}`);
  },

  createSubmission(payload: {
    template_version_id: number;
    title?: string;
    department_id?: number | null;
    data_json: Record<string, unknown>;
    create_office_document?: boolean;
  }) {
    return apiRequest<{
      submission: DocumentSubmissionItem;
      office_document: OfficeDocumentItem | null;
    }>("/api/v1/submissions/", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  userDirectory() {
    return apiRequest<{
      users: Array<{ id: number; username: string; display_name: string; is_chair: boolean }>;
    }>("/api/v1/users/directory/");
  },

  submitSubmissionForApproval(
    submissionId: number,
    payload: {
      consultants?: number[];
      approvers: number[];
      receivers?: number[];
      title?: string;
      note?: string;
    }
  ) {
    return apiRequest<{
      approval_document: { id: number; title: string; status: string; status_label: string; detail_url: string };
      snapshot: { id: number; version_number: number; content_sha256: string; is_approval_snapshot: boolean } | null;
      submission_status: string;
    }>(`/api/v1/submissions/${submissionId}/submit-approval/`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  submitDocumentForApproval(
    docId: number,
    payload: {
      consultants?: number[];
      approvers: number[];
      receivers?: number[];
      title?: string;
      content?: string;
    }
  ) {
    return apiRequest<{
      approval_document: { id: number; title: string; status: string; status_label: string; detail_url: string };
      snapshot: { id: number; version_number: number; content_sha256: string; is_approval_snapshot: boolean };
    }>(`/api/v1/documents/${docId}/submit-approval/`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  actOnApproval(approvalId: number, action: "approve" | "reject" | "withdraw" | "redraft", comment = "") {
    return apiRequest<{
      approval_document: { id: number; title: string; status: string; status_label: string };
    }>(`/api/v1/approvals/${approvalId}/action/`, {
      method: "POST",
      body: JSON.stringify({ action, comment }),
    });
  },

  listSermons(q = "") {
    const qs = q ? `?q=${encodeURIComponent(q)}` : "";
    return apiRequest<{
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
    }>(`/api/v1/worship/sermons/${qs}`);
  },

  createSermon(payload: {
    sermon_date: string;
    service_type: string;
    title: string;
    preacher: string;
    scripture: string;
    series?: string;
    key_message?: string;
    small_group_questions?: string;
  }) {
    return apiRequest("/api/v1/worship/sermons/", { method: "POST", body: JSON.stringify(payload) });
  },

  listWorshipServices() {
    return apiRequest<{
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
    }>("/api/v1/worship/services/");
  },

  createWorshipService(payload: {
    service_date: string;
    service_name: string;
    theme?: string;
    sermon_id?: number | null;
    hymns?: Array<{ title: string; hymn_number?: string }>;
    bulletin_notes?: string;
  }) {
    return apiRequest("/api/v1/worship/services/", { method: "POST", body: JSON.stringify(payload) });
  },

  getChurchAnalytics(params: { year?: string; onlyApproved?: boolean } = {}) {
    const qs = new URLSearchParams();
    if (params.year) qs.set("year", params.year);
    if (params.onlyApproved === false) qs.set("only_approved", "false");
    return apiRequest<{
      only_approved: boolean;
      summary: { submission_count: number; total_participants: number; total_amount_krw: number };
      by_department: Array<{ department: string; count: number; participants: number; amount_krw: number }>;
      by_month: Array<{ month: string; count: number; participants: number; amount_krw: number }>;
      items: Array<{
        id: number;
        title: string;
        template_name: string;
        department: string;
        status: string;
        status_label: string;
        event_date: string | null;
        participant_count: number;
        amount_krw: number;
      }>;
    }>(`/api/v1/data/analytics/?${qs.toString()}`);
  },

  getOnlyOfficeConfig(docId: number) {
    return apiRequest<{
      configured: boolean;
      detail?: string;
      server_url?: string;
      script_url?: string;
      config?: Record<string, unknown>;
    }>(`/api/v1/office/onlyoffice/${docId}/config/`);
  },

  publicHome() {
    return apiRequest<{
      church: { id: number; name: string; slug: string };
      sections: Array<{
        id: number;
        section_type: string;
        title: string;
        subtitle: string;
        body: string;
        display_order: number;
      }>;
      latest_bulletin: {
        id: number;
        service_date: string;
        service_type: string;
        title: string;
        sermon_title: string;
        preacher: string;
        scripture: string;
        video_url: string;
        public_html: string;
        public_path: string;
      } | null;
      social: {
        accounts: Array<{
          id: number;
          provider: string;
          provider_label?: string;
          channel_name: string;
          channel_url: string;
        }>;
        latest_feed: Array<{
          id: number;
          provider: string;
          provider_label: string;
          title: string;
          external_url: string;
          embed_id: string;
          thumbnail_url: string;
          published_at: string;
        }>;
        youtube: Array<{
          id: number;
          provider: string;
          provider_label: string;
          title: string;
          external_url: string;
          embed_id: string;
          published_at: string;
        }>;
        instagram: Array<{
          id: number;
          provider: string;
          provider_label: string;
          title: string;
          external_url: string;
          published_at: string;
        }>;
      };
    }>("/api/v1/public/home/");
  },

  publicBulletinArchive() {
    return apiRequest<{
      bulletins: Array<{
        id: number;
        service_date: string;
        service_type: string;
        title: string;
        sermon_title: string;
        preacher: string;
        scripture: string;
        public_html: string;
        public_path: string;
      }>;
    }>("/api/v1/public/bulletins/archive/");
  },

  listBulletins() {
    return apiRequest<{
      can_manage: boolean;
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
        public_html: string;
        public_path: string;
      }>;
    }>("/api/v1/bulletins/");
  },

  createBulletin(payload: {
    service_date: string;
    service_type: string;
    title: string;
    sermon_title?: string;
    preacher?: string;
    scripture?: string;
    announcements?: Array<{ title: string; body?: string }>;
    meditation_text?: string;
    video_url?: string;
  }) {
    return apiRequest("/api/v1/bulletins/", { method: "POST", body: JSON.stringify(payload) });
  },

  transitionBulletin(bulletinId: number, status: string) {
    return apiRequest(`/api/v1/bulletins/${bulletinId}/transition/`, {
      method: "POST",
      body: JSON.stringify({ status }),
    });
  },

  listCmsSections() {
    return apiRequest<{
      can_manage: boolean;
      sections: Array<{
        id: number;
        section_type: string;
        title: string;
        subtitle: string;
        body: string;
        display_order: number;
        is_published: boolean;
      }>;
    }>("/api/v1/cms/sections/");
  },

  createCmsSection(payload: {
    section_type: string;
    title: string;
    subtitle?: string;
    body?: string;
    display_order?: number;
  }) {
    return apiRequest("/api/v1/cms/sections/", { method: "POST", body: JSON.stringify(payload) });
  },

  listSocialPosts() {
    return apiRequest<{
      can_manage: boolean;
      posts: Array<{
        id: number;
        provider: string;
        title: string;
        external_url: string;
        embed_id: string;
      }>;
    }>("/api/v1/cms/social/posts/");
  },

  saveSocialPost(payload: { id?: number; title: string; external_url: string }) {
    return apiRequest("/api/v1/cms/social/posts/", { method: "POST", body: JSON.stringify(payload) });
  },

  deleteSocialPost(id: number) {
    return apiRequest<{ ok: boolean; deleted_id: number }>(`/api/v1/cms/social/posts/${id}/`, {
      method: "DELETE",
    });
  },

  syncSocialFeeds() {
    return apiRequest<{
      ok: boolean;
      result: {
        youtube: { configured: boolean; created: number; updated: number; fetched?: number; error?: string };
        instagram: { configured: boolean; created: number; updated: number; detail?: string; error?: string };
      };
    }>("/api/v1/cms/social/sync/", { method: "POST", body: JSON.stringify({}) });
  },

  meetingCapabilities() {
    return apiRequest<{
      capabilities: {
        provider: string;
        display_name: string;
        supports_join_link: boolean;
        supports_auto_create: boolean;
        supports_iframe_embed: boolean;
        supports_attendance_api: boolean;
      };
    }>("/api/v1/meetings/capabilities/");
  },

  listMeetings() {
    return apiRequest<{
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
    }>("/api/v1/meetings/");
  },

  createMeeting(payload: {
    title: string;
    meeting_type: string;
    department_id?: number | null;
    start_at: string;
    join_url: string;
    agenda?: string;
  }) {
    return apiRequest("/api/v1/meetings/", { method: "POST", body: JSON.stringify(payload) });
  },

  listNotifications() {
    return apiRequest<{
      unread_count: number;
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
    }>("/api/v1/notifications/");
  },

  markNotificationsRead() {
    return apiRequest("/api/v1/notifications/read/", { method: "POST" });
  },
};
