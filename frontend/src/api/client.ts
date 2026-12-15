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
import { standaloneApi } from "./standaloneStore";

let cachedCsrfToken = "";

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "").trim().replace(/\/+$/, "");

// 기본: VITE_API_BASE_URL이 없고 백엔드 API 응답이 없을 때 자동으로 프론트엔드 단독 모드(localStorage) 활성화
let standaloneActive = (import.meta.env.VITE_STANDALONE_MODE || "").toLowerCase() === "true";

export function isStandaloneMode(): boolean {
  return standaloneActive;
}

export function apiUrl(path: string): string {
  if (!API_BASE_URL) return path;
  return `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

function getCookie(name: string): string {
  const match = document.cookie.match(new RegExp(`(^| )${name}=([^;]+)`));
  return match ? decodeURIComponent(match[2]) : "";
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || "GET").toUpperCase();
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> | undefined),
  };

  if (method !== "GET" && method !== "HEAD") {
    headers["Content-Type"] = headers["Content-Type"] || "application/json";
    headers["X-CSRFToken"] = getCookie("csrftoken") || cachedCsrfToken;
  }

  const res = await fetch(apiUrl(path), {
    credentials: "include",
    ...init,
    headers,
  });

  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    throw new Error("NON_JSON_RESPONSE");
  }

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

async function withStandaloneFallback<T>(
  remoteCall: () => Promise<T>,
  localCall: () => Promise<T>
): Promise<T> {
  if (standaloneActive) {
    return localCall();
  }
  try {
    return await remoteCall();
  } catch (err) {
    // 백엔드 미연결(Cloudflare 정적 배포 등) 시 자동으로 단독 모드로 전환
    if (
      !API_BASE_URL &&
      err instanceof Error &&
      (err.message === "NON_JSON_RESPONSE" || err.name === "TypeError")
    ) {
      standaloneActive = true;
      return localCall();
    }
    throw err;
  }
}

export const workspaceApi = {
  async me(): Promise<MeResponse> {
    return withStandaloneFallback(
      async () => {
        const data = await apiRequest<MeResponse>("/api/v1/me/");
        if (data.csrf_token) cachedCsrfToken = data.csrf_token;
        return data;
      },
      () => standaloneApi.me()
    );
  },

  async login(username: string, password: string): Promise<MeResponse> {
    return withStandaloneFallback(
      async () => {
        const data = await apiRequest<MeResponse>("/api/v1/auth/login/", {
          method: "POST",
          body: JSON.stringify({ username, password }),
        });
        if (data.csrf_token) cachedCsrfToken = data.csrf_token;
        return data;
      },
      () => standaloneApi.login(username, password)
    );
  },

  async signup(payload: {
    username: string;
    fullName: string;
    email: string;
    password: string;
  }): Promise<MeResponse> {
    if (standaloneActive || !API_BASE_URL) {
      standaloneActive = true;
      return standaloneApi.signup(payload);
    }
    throw new Error("백엔드 연동 모드에서는 기존 회원가입 화면(/accounts/signup/)을 이용해 주세요.");
  },

  async logout(): Promise<void> {
    return withStandaloneFallback(
      async () => {
        await apiRequest("/api/v1/auth/logout/", { method: "POST" });
      },
      () => standaloneApi.logout()
    );
  },

  dashboard(): Promise<DashboardResponse> {
    return withStandaloneFallback(
      () => apiRequest<DashboardResponse>("/api/v1/dashboard/"),
      () => standaloneApi.dashboard()
    );
  },

  listDocuments(params: { scope?: string; doc_type?: string; q?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.scope) qs.set("scope", params.scope);
    if (params.doc_type) qs.set("doc_type", params.doc_type);
    if (params.q) qs.set("q", params.q);
    return withStandaloneFallback(
      () => apiRequest<{ documents: OfficeDocumentItem[] }>(`/api/v1/documents/?${qs.toString()}`),
      () => standaloneApi.listDocuments(params)
    );
  },

  createDocument(payload: {
    title: string;
    doc_type: string;
    visibility: string;
    department_id?: number | null;
    content?: string;
  }) {
    return withStandaloneFallback(
      () =>
        apiRequest<{ document: OfficeDocumentItem }>("/api/v1/documents/", {
          method: "POST",
          body: JSON.stringify(payload),
        }),
      () => standaloneApi.createDocument(payload)
    );
  },

  getDocument(id: number) {
    return withStandaloneFallback(
      () =>
        apiRequest<{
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
        }>(`/api/v1/documents/${id}/`),
      () => standaloneApi.getDocument(id)
    );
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
    return withStandaloneFallback(
      () =>
        apiRequest<{ document: OfficeDocumentItem }>(`/api/v1/documents/${id}/`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        }),
      () => standaloneApi.updateDocument(id, payload)
    );
  },

  deleteDocument(id: number) {
    return withStandaloneFallback(
      () =>
        apiRequest<{ ok: boolean }>(`/api/v1/documents/${id}/`, {
          method: "DELETE",
        }),
      () => standaloneApi.deleteDocument(id)
    );
  },

  async uploadDocument(payload: {
    file: File;
    title?: string;
    visibility?: string;
    department_id?: number | null;
  }): Promise<{ document: OfficeDocumentItem }> {
    return withStandaloneFallback(
      async () => {
        const form = new FormData();
        form.append("file", payload.file);
        if (payload.title) form.append("title", payload.title);
        if (payload.visibility) form.append("visibility", payload.visibility);
        if (payload.department_id) form.append("department_id", String(payload.department_id));

        const res = await fetch(apiUrl("/api/v1/documents/upload/"), {
          method: "POST",
          credentials: "include",
          headers: { "X-CSRFToken": getCookie("csrftoken") || cachedCsrfToken },
          body: form,
        });
        if (!res.ok) throw new Error(`업로드 실패 (${res.status})`);
        return res.json() as Promise<{ document: OfficeDocumentItem }>;
      },
      () => standaloneApi.uploadDocument(payload)
    );
  },

  async getDocumentBytes(id: number): Promise<{ buffer: ArrayBuffer; etag: string }> {
    return withStandaloneFallback(
      async () => {
        const res = await fetch(apiUrl(`/api/v1/documents/${id}/content/`), {
          credentials: "include",
        });
        if (!res.ok) throw new Error(`문서 바이너리 로드 실패 (${res.status})`);
        return { buffer: await res.arrayBuffer(), etag: res.headers.get("ETag") || "" };
      },
      () => standaloneApi.getDocumentBytes(id)
    );
  },

  async saveDocumentBytes(
    id: number,
    bytes: Uint8Array,
    options: { expectedEtag?: string; note?: string } = {}
  ): Promise<{ document: OfficeDocumentItem }> {
    return withStandaloneFallback(
      async () => {
        const headers: Record<string, string> = {
          "Content-Type": "application/octet-stream",
          "X-CSRFToken": getCookie("csrftoken") || cachedCsrfToken,
        };
        if (options.expectedEtag) headers["X-Expected-ETag"] = options.expectedEtag;
        if (options.note) headers["X-Save-Note"] = encodeURIComponent(options.note);

        const payloadBytes = new Uint8Array(bytes.byteLength);
        payloadBytes.set(bytes);
        const res = await fetch(apiUrl(`/api/v1/documents/${id}/content/`), {
          method: "PUT",
          credentials: "include",
          headers,
          body: new Blob([payloadBytes], { type: "application/octet-stream" }),
        });
        if (!res.ok) throw new Error(`저장 실패 (${res.status})`);
        return res.json() as Promise<{ document: OfficeDocumentItem }>;
      },
      () => standaloneApi.saveDocumentBytes(id, bytes)
    );
  },

  approvalsSummary() {
    return withStandaloneFallback(
      () =>
        apiRequest<{
          inbox: ApprovalSummaryItem[];
          my_documents: ApprovalSummaryItem[];
          received: ApprovalSummaryItem[];
          completed: ApprovalSummaryItem[];
          rejected: ApprovalSummaryItem[];
          legacy_links: Record<string, string>;
        }>("/api/v1/approvals/summary/"),
      () => standaloneApi.approvalsSummary()
    );
  },

  listStorageFolders() {
    return withStandaloneFallback(
      () => apiRequest<{ folders: StorageFolderItem[] }>("/api/v1/storage/folders/"),
      () => standaloneApi.listStorageFolders()
    );
  },

  createStorageFolder(payload: {
    name: string;
    external_folder_id: string;
    purpose: string;
    provider: string;
    folder_path?: string;
  }) {
    return withStandaloneFallback(
      () =>
        apiRequest<StorageFolderItem>("/api/v1/storage/folders/", {
          method: "POST",
          body: JSON.stringify(payload),
        }),
      () => standaloneApi.createStorageFolder(payload)
    );
  },

  connectStorage(payload: {
    action: "connect" | "disconnect";
    provider: string;
    ownership?: string;
    account_email?: string;
  }) {
    return withStandaloneFallback(
      () =>
        apiRequest("/api/v1/storage/connections/", {
          method: "POST",
          body: JSON.stringify(payload),
        }),
      () => standaloneApi.connectStorage()
    );
  },

  listTemplates() {
    return withStandaloneFallback(
      () => apiRequest<{ can_manage: boolean; templates: DocumentTemplateItem[] }>("/api/v1/templates/"),
      () => standaloneApi.listTemplates()
    );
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
    return withStandaloneFallback(
      () =>
        apiRequest<{ template: DocumentTemplateItem }>("/api/v1/templates/", {
          method: "POST",
          body: JSON.stringify(payload),
        }),
      () => standaloneApi.createTemplate(payload)
    );
  },

  listSubmissions(params: { template_id?: number; q?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.template_id) qs.set("template_id", String(params.template_id));
    if (params.q) qs.set("q", params.q);
    return withStandaloneFallback(
      () => apiRequest<{ submissions: DocumentSubmissionItem[] }>(`/api/v1/submissions/?${qs.toString()}`),
      () => standaloneApi.listSubmissions()
    );
  },

  createSubmission(payload: {
    template_version_id: number;
    title?: string;
    department_id?: number | null;
    data_json: Record<string, unknown>;
    create_office_document?: boolean;
  }) {
    return withStandaloneFallback(
      () =>
        apiRequest<{
          submission: DocumentSubmissionItem;
          office_document: OfficeDocumentItem | null;
        }>("/api/v1/submissions/", {
          method: "POST",
          body: JSON.stringify(payload),
        }),
      () => standaloneApi.createSubmission(payload)
    );
  },

  userDirectory() {
    return withStandaloneFallback(
      () =>
        apiRequest<{
          users: Array<{ id: number; username: string; display_name: string; is_chair: boolean }>;
        }>("/api/v1/users/directory/"),
      () => standaloneApi.userDirectory()
    );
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
    return withStandaloneFallback(
      () =>
        apiRequest<{
          approval_document: { id: number; title: string; status: string; status_label: string; detail_url: string };
          snapshot: { id: number; version_number: number; content_sha256: string; is_approval_snapshot: boolean } | null;
          submission_status: string;
        }>(`/api/v1/submissions/${submissionId}/submit-approval/`, {
          method: "POST",
          body: JSON.stringify(payload),
        }),
      () => standaloneApi.submitSubmissionForApproval(submissionId, payload)
    );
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
    return withStandaloneFallback(
      () =>
        apiRequest<{
          approval_document: { id: number; title: string; status: string; status_label: string; detail_url: string };
          snapshot: { id: number; version_number: number; content_sha256: string; is_approval_snapshot: boolean };
        }>(`/api/v1/documents/${docId}/submit-approval/`, {
          method: "POST",
          body: JSON.stringify(payload),
        }),
      () => standaloneApi.submitDocumentForApproval(docId, payload)
    );
  },

  actOnApproval(approvalId: number, action: "approve" | "reject" | "withdraw" | "redraft", comment = "") {
    return withStandaloneFallback(
      () =>
        apiRequest<{
          approval_document: { id: number; title: string; status: string; status_label: string };
        }>(`/api/v1/approvals/${approvalId}/action/`, {
          method: "POST",
          body: JSON.stringify({ action, comment }),
        }),
      () => standaloneApi.actOnApproval(approvalId, action)
    );
  },

  listSermons(q = "") {
    const qs = q ? `?q=${encodeURIComponent(q)}` : "";
    return withStandaloneFallback(
      () =>
        apiRequest<{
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
        }>(`/api/v1/worship/sermons/${qs}`),
      () => standaloneApi.listSermons()
    );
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
    return withStandaloneFallback(
      () => apiRequest("/api/v1/worship/sermons/", { method: "POST", body: JSON.stringify(payload) }),
      () => standaloneApi.createSermon(payload)
    );
  },

  listWorshipServices() {
    return withStandaloneFallback(
      () =>
        apiRequest<{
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
        }>("/api/v1/worship/services/"),
      () => standaloneApi.listWorshipServices()
    );
  },

  createWorshipService(payload: {
    service_date: string;
    service_name: string;
    theme?: string;
    sermon_id?: number | null;
    hymns?: Array<{ title: string; hymn_number?: string }>;
    bulletin_notes?: string;
  }) {
    return withStandaloneFallback(
      () => apiRequest("/api/v1/worship/services/", { method: "POST", body: JSON.stringify(payload) }),
      () => standaloneApi.createWorshipService(payload)
    );
  },

  getChurchAnalytics(params: { year?: string; onlyApproved?: boolean } = {}) {
    const qs = new URLSearchParams();
    if (params.year) qs.set("year", params.year);
    if (params.onlyApproved === false) qs.set("only_approved", "false");
    return withStandaloneFallback(
      () =>
        apiRequest<{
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
        }>(`/api/v1/data/analytics/?${qs.toString()}`),
      () => standaloneApi.getChurchAnalytics(params)
    );
  },

  getOnlyOfficeConfig(docId: number) {
    return withStandaloneFallback(
      () =>
        apiRequest<{
          configured: boolean;
          detail?: string;
          server_url?: string;
          script_url?: string;
          config?: Record<string, unknown>;
        }>(`/api/v1/office/onlyoffice/${docId}/config/`),
      () => standaloneApi.getOnlyOfficeConfig()
    );
  },

  publicHome() {
    return withStandaloneFallback(
      () =>
        apiRequest<{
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
        }>("/api/v1/public/home/"),
      () => standaloneApi.publicHome()
    );
  },

  publicBulletinArchive() {
    return withStandaloneFallback(
      () =>
        apiRequest<{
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
        }>("/api/v1/public/bulletins/archive/"),
      () => standaloneApi.publicBulletinArchive()
    );
  },

  listBulletins() {
    return withStandaloneFallback(
      () =>
        apiRequest<{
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
        }>("/api/v1/bulletins/"),
      () => standaloneApi.listBulletins()
    );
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
    return withStandaloneFallback(
      () => apiRequest("/api/v1/bulletins/", { method: "POST", body: JSON.stringify(payload) }),
      () => standaloneApi.createBulletin(payload)
    );
  },

  transitionBulletin(bulletinId: number, status: string) {
    return withStandaloneFallback(
      () =>
        apiRequest(`/api/v1/bulletins/${bulletinId}/transition/`, {
          method: "POST",
          body: JSON.stringify({ status }),
        }),
      () => standaloneApi.transitionBulletin(bulletinId, status)
    );
  },

  listCmsSections() {
    return withStandaloneFallback(
      () =>
        apiRequest<{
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
        }>("/api/v1/cms/sections/"),
      () => standaloneApi.listCmsSections()
    );
  },

  createCmsSection(payload: {
    section_type: string;
    title: string;
    subtitle?: string;
    body?: string;
    display_order?: number;
  }) {
    return withStandaloneFallback(
      () => apiRequest("/api/v1/cms/sections/", { method: "POST", body: JSON.stringify(payload) }),
      () => standaloneApi.createCmsSection(payload)
    );
  },

  listSocialPosts() {
    return withStandaloneFallback(
      () =>
        apiRequest<{
          can_manage: boolean;
          posts: Array<{
            id: number;
            provider: string;
            title: string;
            external_url: string;
            embed_id: string;
          }>;
        }>("/api/v1/cms/social/posts/"),
      () => standaloneApi.listSocialPosts()
    );
  },

  createSocialPost(payload: { provider: string; title: string; external_url: string }) {
    return withStandaloneFallback(
      () => apiRequest("/api/v1/cms/social/posts/", { method: "POST", body: JSON.stringify(payload) }),
      () => standaloneApi.createSocialPost(payload)
    );
  },

  meetingCapabilities() {
    return withStandaloneFallback(
      () =>
        apiRequest<{
          capabilities: {
            provider: string;
            display_name: string;
            supports_join_link: boolean;
            supports_auto_create: boolean;
            supports_iframe_embed: boolean;
            supports_attendance_api: boolean;
          };
        }>("/api/v1/meetings/capabilities/"),
      () => standaloneApi.meetingCapabilities()
    );
  },

  listMeetings() {
    return withStandaloneFallback(
      () =>
        apiRequest<{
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
        }>("/api/v1/meetings/"),
      () => standaloneApi.listMeetings()
    );
  },

  createMeeting(payload: {
    title: string;
    meeting_type: string;
    department_id?: number | null;
    start_at: string;
    join_url: string;
    agenda?: string;
  }) {
    return withStandaloneFallback(
      () => apiRequest("/api/v1/meetings/", { method: "POST", body: JSON.stringify(payload) }),
      () => standaloneApi.createMeeting(payload)
    );
  },

  listNotifications() {
    return withStandaloneFallback(
      () =>
        apiRequest<{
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
        }>("/api/v1/notifications/"),
      () => standaloneApi.listNotifications()
    );
  },

  markNotificationsRead() {
    return withStandaloneFallback(
      () => apiRequest("/api/v1/notifications/read/", { method: "POST" }),
      () => standaloneApi.markNotificationsRead()
    );
  },
};
