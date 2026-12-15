export interface ChurchInfo {
  id: number;
  name: string;
  slug: string;
}

export interface DepartmentMembershipInfo {
  department_id: number;
  department__name: string;
  department__code: string;
  role: string;
  is_primary: boolean;
}

export interface WorkspaceUser {
  id: number;
  username: string;
  email: string;
  display_name: string;
  is_superuser: boolean;
  groups: string[];
  roles: string[];
  departments: DepartmentMembershipInfo[];
}

export interface MeResponse {
  authenticated: boolean;
  csrf_token: string;
  church: ChurchInfo;
  user: WorkspaceUser | null;
}

export interface OfficeDocumentItem {
  id: number;
  title: string;
  doc_type: "HWP" | "HWPX" | "DOCX" | "XLSX" | "PPTX" | "PDF" | "HTML" | "MD" | "TXT";
  doc_type_label: string;
  mime_type: string;
  visibility: "PRIVATE" | "DEPARTMENT" | "OFFICIAL";
  visibility_label: string;
  created_by: {
    id: number;
    username: string;
    display_name: string;
  };
  department: {
    id: number;
    name: string;
    code: string;
  } | null;
  storage_provider: string;
  storage_folder_id: number | null;
  file_size: number;
  content_sha256: string;
  remote_etag: string;
  sync_status: string;
  version: number;
  is_starred: boolean;
  approval_document_id: number | null;
  metadata_json?: {
    template_id?: number;
    template_version_id?: number;
    field_bindings?: Record<string, string>;
    [key: string]: unknown;
  };
  last_opened_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApprovalSummaryItem {
  id: number;
  title: string;
  status: string;
  status_label: string;
  created_by: string;
  updated_at: string;
  legacy_url?: string;
  detail_url?: string;
}

export interface DashboardResponse {
  recent_documents: OfficeDocumentItem[];
  starred_documents: OfficeDocumentItem[];
  document_counts: {
    total: number;
    mine: number;
    department: number;
    official: number;
  };
  approvals: {
    inbox_count: number;
    my_docs_count: number;
    received_count: number;
    completed_count: number;
    rejected_count: number;
    pending_items: ApprovalSummaryItem[];
  };
  storage: {
    google_drive_oauth_configured: boolean;
    google_drive_status: string;
    google_drive_email: string;
    default_provider: string;
  };
}

export interface StorageFolderItem {
  id: number;
  name: string;
  purpose: string;
  purpose_label: string;
  provider: string;
  external_folder_id: string;
  folder_path: string;
  department_id: number | null;
  department_name: string | null;
  is_default: boolean;
}

export interface JsonSchemaProperty {
  type: "string" | "integer" | "boolean";
  title?: string;
  format?: "date";
  enum?: string[];
  default?: string | number | boolean;
  minimum?: number;
  maximum?: number;
  "x-widget"?: "text" | "textarea" | "currency";
  "x-normalize"?: "event_date" | "amount_krw" | "participant_count";
}

export interface TemplateSchemaJson {
  type: "object";
  required?: string[];
  properties: Record<string, JsonSchemaProperty>;
}

export interface TemplateVersionItem {
  id: number;
  version_number: number;
  source_file_id: string;
  source_file_name: string;
  schema_json: TemplateSchemaJson;
  bindings_json: Record<string, { target: string; kind?: string; format?: string }>;
  is_published: boolean;
  created_at: string;
}

export interface DocumentTemplateItem {
  id: number;
  name: string;
  slug: string;
  category: string;
  category_label: string;
  doc_type: OfficeDocumentItem["doc_type"];
  description: string;
  visibility: string;
  requires_approval: boolean;
  department: { id: number; name: string } | null;
  latest_version: TemplateVersionItem | null;
  version_count: number;
  updated_at: string;
}

export interface DocumentSubmissionItem {
  id: number;
  title: string;
  status: string;
  status_label: string;
  template_id: number;
  template_name: string;
  template_slug: string;
  template_version_id: number;
  template_version_number: number;
  doc_type: OfficeDocumentItem["doc_type"];
  requires_approval: boolean;
  created_by: { id: number; username: string; display_name: string };
  department: { id: number; name: string } | null;
  data_json: Record<string, unknown>;
  event_date: string | null;
  amount_krw: number | null;
  participant_count: number | null;
  office_document_id: number | null;
  approval_document_id: number | null;
  pilot_approval?: boolean;
  field_bindings: Record<string, string>;
  schema_json?: TemplateSchemaJson;
  created_at: string;
  updated_at: string;
}
