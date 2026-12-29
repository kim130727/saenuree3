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

// Keep the UI contracts for future adapters. Never send credentials or data.
export const getCsrfToken = () => "";

export async function apiRequest<T>(_path: string, _init?: RequestInit): Promise<T> {
  throw new Error("업무 서비스가 중단되었습니다.");
}

type WorkspacePort = {
  me(): Promise<MeResponse>;
  login(username: string, password: string): Promise<MeResponse>;
  signup(payload: {
    username: string;
    fullName: string;
    email: string;
    password: string;
    passwordConfirm: string;
  }): Promise<{
    ok: boolean;
  }>;
  logout(): Promise<void>;
  dashboard(): Promise<DashboardResponse>;
  listDocuments(params?: {
    scope?: string;
    doc_type?: string;
    q?: string;
  }): Promise<{
    documents: OfficeDocumentItem[];
  }>;
  createDocument(payload: {
    title: string;
    doc_type: string;
    visibility: string;
    department_id?: number | null;
    content?: string;
  }): Promise<{
    document: OfficeDocumentItem;
  }>;
  getDocument(id: number): Promise<{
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
  }>;
  updateDocument(id: number, payload: {
    title?: string;
    content?: string;
    is_starred?: boolean;
    expected_etag?: string;
    note?: string;
  }): Promise<{
    document: OfficeDocumentItem;
  }>;
  deleteDocument(id: number): Promise<{
    ok: boolean;
  }>;
  uploadDocument(_payload: {
    file: File;
    title?: string;
    visibility?: string;
    department_id?: number | null;
  }): Promise<{
    document: OfficeDocumentItem;
  }>;
  getDocumentBytes(_id: number): Promise<{
    buffer: ArrayBuffer;
    etag: string;
  }>;
  saveDocumentBytes(_id: number, _bytes: Uint8Array, _options?: {
    expectedEtag?: string;
    note?: string;
  }): Promise<{
    document: OfficeDocumentItem;
  }>;
  approvalsSummary(): Promise<{
    inbox: ApprovalSummaryItem[];
    my_documents: ApprovalSummaryItem[];
    received: ApprovalSummaryItem[];
    completed: ApprovalSummaryItem[];
    rejected: ApprovalSummaryItem[];
    legacy_links: Record<string, string>;
  }>;
  listStorageFolders(): Promise<{
    folders: StorageFolderItem[];
  }>;
  createStorageFolder(payload: {
    name: string;
    external_folder_id: string;
    purpose: string;
    provider: string;
    folder_path?: string;
  }): Promise<StorageFolderItem>;
  connectStorage(payload: {
    action: "connect" | "disconnect";
    provider: string;
    ownership?: string;
    account_email?: string;
  }): Promise<unknown>;
  listTemplates(): Promise<{
    can_manage: boolean;
    templates: DocumentTemplateItem[];
  }>;
  createTemplate(payload: {
    name: string;
    slug: string;
    category: string;
    doc_type: string;
    description: string;
    requires_approval: boolean;
    schema_json: TemplateSchemaJson;
    bindings_json: Record<string, {
      target: string;
      kind: string;
      format?: string;
    }>;
  }): Promise<{
    template: DocumentTemplateItem;
  }>;
  listSubmissions(params?: {
    template_id?: number;
    q?: string;
  }): Promise<{
    submissions: DocumentSubmissionItem[];
  }>;
  createSubmission(payload: {
    template_version_id: number;
    title?: string;
    department_id?: number | null;
    data_json: Record<string, unknown>;
    create_office_document?: boolean;
  }): Promise<{
    submission: DocumentSubmissionItem;
    office_document: OfficeDocumentItem | null;
  }>;
  userDirectory(): Promise<{
    users: Array<{
      id: number;
      username: string;
      display_name: string;
      is_chair: boolean;
    }>;
  }>;
  submitSubmissionForApproval(submissionId: number, payload: {
    consultants?: number[];
    approvers: number[];
    receivers?: number[];
    title?: string;
    note?: string;
  }): Promise<{
    approval_document: {
      id: number;
      title: string;
      status: string;
      status_label: string;
      detail_url: string;
    };
    snapshot: {
      id: number;
      version_number: number;
      content_sha256: string;
      is_approval_snapshot: boolean;
    } | null;
    submission_status: string;
  }>;
  submitDocumentForApproval(docId: number, payload: {
    consultants?: number[];
    approvers: number[];
    receivers?: number[];
    title?: string;
    content?: string;
  }): Promise<{
    approval_document: {
      id: number;
      title: string;
      status: string;
      status_label: string;
      detail_url: string;
    };
    snapshot: {
      id: number;
      version_number: number;
      content_sha256: string;
      is_approval_snapshot: boolean;
    };
  }>;
  actOnApproval(approvalId: number, action: "approve" | "reject" | "withdraw" | "redraft", comment?: string): Promise<{
    approval_document: {
      id: number;
      title: string;
      status: string;
      status_label: string;
    };
  }>;
  listSermons(q?: string): Promise<{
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
  }>;
  createSermon(payload: {
    sermon_date: string;
    service_type: string;
    title: string;
    preacher: string;
    scripture: string;
    series?: string;
    key_message?: string;
    small_group_questions?: string;
  }): Promise<unknown>;
  listWorshipServices(): Promise<{
    services: Array<{
      id: number;
      service_date: string;
      service_name: string;
      theme: string;
      sermon: {
        id: number;
        title: string;
        preacher: string;
        scripture: string;
        key_message: string;
      } | null;
      order_items: Array<{
        order: number;
        category: string;
        title: string;
        assignee: string;
      }>;
      hymns: Array<{
        title: string;
        hymn_number?: string;
      }>;
      bulletin_notes: string;
    }>;
  }>;
  createWorshipService(payload: {
    service_date: string;
    service_name: string;
    theme?: string;
    sermon_id?: number | null;
    hymns?: Array<{
      title: string;
      hymn_number?: string;
    }>;
    bulletin_notes?: string;
  }): Promise<unknown>;
  getChurchAnalytics(params?: {
    year?: string;
    onlyApproved?: boolean;
  }): Promise<{
    only_approved: boolean;
    summary: {
      submission_count: number;
      total_participants: number;
      total_amount_krw: number;
    };
    by_department: Array<{
      department: string;
      count: number;
      participants: number;
      amount_krw: number;
    }>;
    by_month: Array<{
      month: string;
      count: number;
      participants: number;
      amount_krw: number;
    }>;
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
  }>;
  getOnlyOfficeConfig(docId: number): Promise<{
    configured: boolean;
    detail?: string;
    server_url?: string;
    script_url?: string;
    config?: Record<string, unknown>;
  }>;
  publicHome(): Promise<{
    church: {
      id: number;
      name: string;
      slug: string;
    };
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
  }>;
  publicBulletinArchive(): Promise<{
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
  }>;
  listBulletins(): Promise<{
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
  }>;
  createBulletin(payload: {
    service_date: string;
    service_type: string;
    title: string;
    sermon_title?: string;
    preacher?: string;
    scripture?: string;
    announcements?: Array<{
      title: string;
      body?: string;
    }>;
    meditation_text?: string;
    video_url?: string;
  }): Promise<unknown>;
  transitionBulletin(bulletinId: number, status: string): Promise<unknown>;
  listCmsSections(): Promise<{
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
  }>;
  createCmsSection(payload: {
    section_type: string;
    title: string;
    subtitle?: string;
    body?: string;
    display_order?: number;
  }): Promise<unknown>;
  listSocialPosts(): Promise<{
    can_manage: boolean;
    posts: Array<{
      id: number;
      provider: string;
      title: string;
      external_url: string;
      embed_id: string;
    }>;
  }>;
  saveSocialPost(payload: {
    id?: number;
    title: string;
    external_url: string;
  }): Promise<unknown>;
  deleteSocialPost(id: number): Promise<{
    ok: boolean;
    deleted_id: number;
  }>;
  syncSocialFeeds(): Promise<{
    ok: boolean;
    result: {
      youtube: {
        configured: boolean;
        created: number;
        updated: number;
        fetched?: number;
        error?: string;
      };
      instagram: {
        configured: boolean;
        created: number;
        updated: number;
        detail?: string;
        error?: string;
      };
    };
  }>;
  meetingCapabilities(): Promise<{
    capabilities: {
      provider: string;
      display_name: string;
      supports_join_link: boolean;
      supports_auto_create: boolean;
      supports_iframe_embed: boolean;
      supports_attendance_api: boolean;
    };
  }>;
  listMeetings(): Promise<{
    meetings: Array<{
      id: number;
      title: string;
      meeting_type: string;
      meeting_type_label: string;
      provider: string;
      join_url: string;
      start_at: string;
      agenda: string;
      department: {
        id: number;
        name: string;
      } | null;
      host: string;
    }>;
  }>;
  createMeeting(payload: {
    title: string;
    meeting_type: string;
    department_id?: number | null;
    start_at: string;
    join_url: string;
    agenda?: string;
  }): Promise<unknown>;
  listNotifications(): Promise<{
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
  }>;
  markNotificationsRead(): Promise<unknown>;
};

async function unavailable(): Promise<never> {
  throw new Error("업무 서비스가 중단되었습니다.");
}

export const workspaceApi: WorkspacePort = {
  me: unavailable,
  login: unavailable,
  signup: unavailable,
  logout: unavailable,
  dashboard: unavailable,
  listDocuments: unavailable,
  createDocument: unavailable,
  getDocument: unavailable,
  updateDocument: unavailable,
  deleteDocument: unavailable,
  uploadDocument: unavailable,
  getDocumentBytes: unavailable,
  saveDocumentBytes: unavailable,
  approvalsSummary: unavailable,
  listStorageFolders: unavailable,
  createStorageFolder: unavailable,
  connectStorage: unavailable,
  listTemplates: unavailable,
  createTemplate: unavailable,
  listSubmissions: unavailable,
  createSubmission: unavailable,
  userDirectory: unavailable,
  submitSubmissionForApproval: unavailable,
  submitDocumentForApproval: unavailable,
  actOnApproval: unavailable,
  listSermons: unavailable,
  createSermon: unavailable,
  listWorshipServices: unavailable,
  createWorshipService: unavailable,
  getChurchAnalytics: unavailable,
  getOnlyOfficeConfig: unavailable,
  publicHome: unavailable,
  publicBulletinArchive: unavailable,
  listBulletins: unavailable,
  createBulletin: unavailable,
  transitionBulletin: unavailable,
  listCmsSections: unavailable,
  createCmsSection: unavailable,
  listSocialPosts: unavailable,
  saveSocialPost: unavailable,
  deleteSocialPost: unavailable,
  syncSocialFeeds: unavailable,
  meetingCapabilities: unavailable,
  listMeetings: unavailable,
  createMeeting: unavailable,
  listNotifications: unavailable,
  markNotificationsRead: unavailable,
};
