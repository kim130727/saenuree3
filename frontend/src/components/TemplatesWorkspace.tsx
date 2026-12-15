import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, ExternalLink, FileText, LayoutTemplate, Plus, Send, Trash2, Wrench } from "lucide-react";
import { workspaceApi } from "../api/client";
import {
  bindingKindLabel,
  bindingPlaceholderForDocType,
  defaultBindingKindForDocType,
} from "../adapters/office/templateBinder";
import { ApprovalSubmitModal } from "./ApprovalSubmitModal";
import { isPilot } from "../approvals/pilot";
import type {
  DepartmentMembershipInfo,
  DocumentSubmissionItem,
  DocumentTemplateItem,
  JsonSchemaProperty,
  TemplateSchemaJson,
} from "../types/workspace";

interface TemplatesWorkspaceProps {
  departments: DepartmentMembershipInfo[];
  onOpenOfficeDocument: (docId: number) => Promise<void>;
}

interface BuilderFieldDraft {
  key: string;
  title: string;
  fieldType: "text" | "textarea" | "integer" | "currency" | "date";
  required: boolean;
  hwpBinding: string;
}

export function TemplatesWorkspace({
  departments,
  onOpenOfficeDocument,
}: TemplatesWorkspaceProps) {
  const [templates, setTemplates] = useState<DocumentTemplateItem[]>([]);
  const [submissions, setSubmissions] = useState<DocumentSubmissionItem[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);

  const [selectedTemplate, setSelectedTemplate] = useState<DocumentTemplateItem | null>(null);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [formDepartmentId, setFormDepartmentId] = useState<string>("");
  const [formMessage, setFormMessage] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Template Builder 상태
  const [builderOpen, setBuilderOpen] = useState(false);
  const [tplName, setTplName] = useState("");
  const [tplSlug, setTplSlug] = useState("");
  const [tplCategory, setTplCategory] = useState("ADMIN");
  const [tplDocType, setTplDocType] = useState("HWPX");
  const [tplDesc, setTplDesc] = useState("");
  const [tplApproval, setTplApproval] = useState(true);
  const [builderFields, setBuilderFields] = useState<BuilderFieldDraft[]>([
    { key: "title_field", title: "제목", fieldType: "text", required: true, hwpBinding: "제목" },
    { key: "event_date", title: "일자", fieldType: "date", required: true, hwpBinding: "일자" },
    { key: "amount_krw", title: "금액(원)", fieldType: "currency", required: false, hwpBinding: "금액" },
  ]);
  const [builderError, setBuilderError] = useState("");
  const [approvalTarget, setApprovalTarget] = useState<DocumentSubmissionItem | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [tplRes, subRes] = await Promise.all([
        workspaceApi.listTemplates(),
        workspaceApi.listSubmissions(),
      ]);
      setTemplates(tplRes.templates);
      setCanManage(tplRes.can_manage);
      setSubmissions(subRes.submissions);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleSelectTemplate = (tpl: DocumentTemplateItem) => {
    setSelectedTemplate(tpl);
    setBuilderOpen(false);
    setFormMessage("");
    setFormError("");
    const initial: Record<string, string> = {};
    const props = tpl.latest_version?.schema_json.properties || {};
    for (const [k, spec] of Object.entries(props)) {
      if (spec.default !== undefined) {
        initial[k] = String(spec.default);
      } else {
        initial[k] = "";
      }
    }
    setFormValues(initial);
    setFormDepartmentId(departments[0] ? String(departments[0].department_id) : "");
  };

  const handleSubmitForm = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTemplate?.latest_version) return;
    setSubmitting(true);
    setFormError("");
    setFormMessage("");

    const props = selectedTemplate.latest_version.schema_json.properties;
    const dataJson: Record<string, unknown> = {};
    for (const [key, prop] of Object.entries(props)) {
      const raw = formValues[key];
      if (raw === "" || raw === undefined) continue;
      if (prop.type === "integer") {
        dataJson[key] = Number(raw);
      } else if (prop.type === "boolean") {
        dataJson[key] = raw === "true";
      } else {
        dataJson[key] = raw;
      }
    }

    try {
      const res = await workspaceApi.createSubmission({
        template_version_id: selectedTemplate.latest_version.id,
        department_id: formDepartmentId ? Number(formDepartmentId) : null,
        data_json: dataJson,
        create_office_document: true,
      });
      setFormMessage("구조화 데이터가 DB에 저장되고 문서가 생성되었습니다.");
      await loadAll();
      if (res.office_document) {
        await onOpenOfficeDocument(res.office_document.id);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "제출 저장에 실패했습니다.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateTemplate = async (e: FormEvent) => {
    e.preventDefault();
    setBuilderError("");
    const properties: Record<string, JsonSchemaProperty> = {};
    const required: string[] = [];
    const bindings: Record<string, { target: string; kind: string; format?: string }> = {};

    for (const f of builderFields) {
      const key = f.key.trim();
      if (!key) continue;
      if (f.required) required.push(key);

      if (f.fieldType === "integer" || f.fieldType === "currency") {
        properties[key] = {
          type: "integer",
          title: f.title.trim() || key,
          minimum: 0,
          ...(f.fieldType === "currency"
            ? { "x-widget": "currency", "x-normalize": "amount_krw" }
            : {}),
        };
      } else if (f.fieldType === "date") {
        properties[key] = {
          type: "string",
          format: "date",
          title: f.title.trim() || key,
          "x-normalize": "event_date",
        };
      } else {
        properties[key] = {
          type: "string",
          title: f.title.trim() || key,
          "x-widget": f.fieldType === "textarea" ? "textarea" : "text",
        };
      }

      if (f.hwpBinding.trim()) {
        bindings[key] = {
          target: f.hwpBinding.trim(),
          kind: defaultBindingKindForDocType(tplDocType),
          ...(f.fieldType === "currency" ? { format: "currency_krw" } : {}),
        };
      }
    }

    const schemaJson: TemplateSchemaJson = {
      type: "object",
      required,
      properties,
    };

    try {
      await workspaceApi.createTemplate({
        name: tplName.trim(),
        slug: tplSlug.trim(),
        category: tplCategory,
        doc_type: tplDocType,
        description: tplDesc.trim(),
        requires_approval: tplApproval,
        schema_json: schemaJson,
        bindings_json: bindings,
      });
      setBuilderOpen(false);
      setTplName("");
      setTplSlug("");
      setTplDesc("");
      await loadAll();
    } catch (err) {
      setBuilderError(err instanceof Error ? err.message : "템플릿 등록에 실패했습니다.");
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
        공식 문서 템플릿을 불러오는 중...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 헤더 + 템플릿 목록 */}
      <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <LayoutTemplate className="w-5 h-5 text-indigo-600" />
              Church Forms — 문서 템플릿 및 동적 입력폼
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Template First · Data First: 입력값은 DB에 저장되고 <strong>HWP 누름틀 · DOCX Content Control · XLSX Named Range · PPTX 플레이스홀더</strong>에 자동 바인딩됩니다.
            </p>
          </div>
          {canManage && (
            <button
              onClick={() => {
                setBuilderOpen((prev) => !prev);
                setSelectedTemplate(null);
              }}
              className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Wrench className="w-4 h-4" />
              {builderOpen ? "빌더 닫기" : "Template Builder"}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {templates.map((tpl) => {
            const active = selectedTemplate?.id === tpl.id;
            return (
              <button
                key={tpl.id}
                onClick={() => handleSelectTemplate(tpl)}
                className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
                  active
                    ? "border-indigo-500 bg-indigo-50/50 ring-2 ring-indigo-200"
                    : "border-slate-200 hover:border-indigo-300 bg-white"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                    {tpl.category_label} · {tpl.doc_type}
                  </span>
                  <span className="text-xs text-slate-500">
                    v{tpl.latest_version?.version_number || 1}
                  </span>
                </div>
                <div className="font-bold text-slate-900">{tpl.name}</div>
                <p className="text-xs text-slate-600 mt-1 line-clamp-2">{tpl.description}</p>
                {tpl.requires_approval && (
                  <div className="mt-2.5 text-[11px] text-indigo-700 font-medium">
                    전자결재 연동 대상
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Template Builder (관리자/목회자/위원장용) */}
      {builderOpen && canManage && (
        <section className="bg-white rounded-2xl border-2 border-slate-300 p-6 space-y-4">
          <h2 className="text-lg font-bold text-slate-900">신규 템플릿 등록 (Template Builder)</h2>
          {builderError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
              {builderError}
            </div>
          )}
          <form onSubmit={handleCreateTemplate} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">템플릿 이름 *</label>
                <input
                  required
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  placeholder="예: 지출결의서"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">영문 코드(slug) *</label>
                <input
                  required
                  value={tplSlug}
                  onChange={(e) => setTplSlug(e.target.value)}
                  placeholder="예: expense-voucher"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">분류</label>
                  <select
                    value={tplCategory}
                    onChange={(e) => setTplCategory(e.target.value)}
                    className="w-full px-2 py-2 rounded-lg border border-slate-300 text-sm"
                  >
                    <option value="EVENT">행사/보고</option>
                    <option value="FINANCE">재정/결의</option>
                    <option value="SERMON">설교</option>
                    <option value="WORSHIP">예배</option>
                    <option value="ADMIN">행정/시설</option>
                    <option value="EDUCATION">교육</option>
                    <option value="MISSION">선교</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">문서 형식</label>
                  <select
                    value={tplDocType}
                    onChange={(e) => setTplDocType(e.target.value)}
                    className="w-full px-2 py-2 rounded-lg border border-slate-300 text-sm"
                  >
                    <option value="HWPX">HWPX (누름틀)</option>
                    <option value="HWP">HWP (누름틀)</option>
                    <option value="DOCX">DOCX (Content Control)</option>
                    <option value="XLSX">XLSX (Named Range / 셀)</option>
                    <option value="PPTX">PPTX (플레이스홀더)</option>
                    <option value="HTML">HTML (전자주보/공지)</option>
                    <option value="MD">MD (Markdown)</option>
                  </select>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">설명</label>
              <input
                value={tplDesc}
                onChange={(e) => setTplDesc(e.target.value)}
                placeholder="템플릿 용도를 간단히 입력하세요."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-800">
                  입력 필드 & {bindingKindLabel(defaultBindingKindForDocType(tplDocType))} 매핑
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setBuilderFields((prev) => [
                      ...prev,
                      {
                        key: `field_${prev.length + 1}`,
                        title: "",
                        fieldType: "text",
                        required: false,
                        hwpBinding: "",
                      },
                    ])
                  }
                  className="text-xs px-2.5 py-1 rounded bg-indigo-50 text-indigo-700 font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  필드 추가
                </button>
              </div>
              {builderFields.map((f, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    value={f.key}
                    onChange={(e) =>
                      setBuilderFields((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, key: e.target.value } : it))
                      )
                    }
                    placeholder="필드 키"
                    className="col-span-3 px-2.5 py-1.5 rounded border border-slate-300 text-xs"
                  />
                  <input
                    value={f.title}
                    onChange={(e) =>
                      setBuilderFields((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, title: e.target.value } : it))
                      )
                    }
                    placeholder="표시 이름"
                    className="col-span-3 px-2.5 py-1.5 rounded border border-slate-300 text-xs"
                  />
                  <select
                    value={f.fieldType}
                    onChange={(e) =>
                      setBuilderFields((prev) =>
                        prev.map((it, i) =>
                          i === idx
                            ? { ...it, fieldType: e.target.value as BuilderFieldDraft["fieldType"] }
                            : it
                        )
                      )
                    }
                    className="col-span-2 px-2 py-1.5 rounded border border-slate-300 text-xs"
                  >
                    <option value="text">텍스트</option>
                    <option value="textarea">장문</option>
                    <option value="date">날짜</option>
                    <option value="integer">정수</option>
                    <option value="currency">금액(원)</option>
                  </select>
                  <input
                    value={f.hwpBinding}
                    onChange={(e) =>
                      setBuilderFields((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, hwpBinding: e.target.value } : it))
                      )
                    }
                    placeholder={bindingPlaceholderForDocType(tplDocType)}
                    className="col-span-2 px-2.5 py-1.5 rounded border border-slate-300 text-xs"
                  />
                  <label className="col-span-1 flex items-center justify-center text-xs gap-1">
                    <input
                      type="checkbox"
                      checked={f.required}
                      onChange={(e) =>
                        setBuilderFields((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, required: e.target.checked } : it))
                        )
                      }
                    />
                    필수
                  </label>
                  <button
                    type="button"
                    onClick={() => setBuilderFields((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 p-1 text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between pt-2">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={tplApproval}
                  onChange={(e) => setTplApproval(e.target.checked)}
                />
                전자결재 상신 필요 템플릿
              </label>
              <button
                type="submit"
                className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer"
              >
                템플릿 배포 (v1)
              </button>
            </div>
          </form>
        </section>
      )}

      {/* 동적 JSON Schema 입력폼 (Form Mode) */}
      {selectedTemplate?.latest_version && (
        <section className="bg-white rounded-2xl border-2 border-indigo-200 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                {selectedTemplate.name} 작성 (v{selectedTemplate.latest_version.version_number})
              </h2>
              <p className="text-xs text-slate-500">
                입력 후 저장하면 DB에 구조화 데이터가 저장되고 한글({selectedTemplate.doc_type}) 문서가 자동 생성됩니다.
              </p>
            </div>
          </div>

          {formError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
              {formError}
            </div>
          )}
          {formMessage && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              {formMessage}
            </div>
          )}

          <form onSubmit={handleSubmitForm} className="space-y-4">
            {departments.length > 0 && (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">담당 부서</label>
                <select
                  value={formDepartmentId}
                  onChange={(e) => setFormDepartmentId(e.target.value)}
                  className="w-full max-w-xs px-3 py-2 rounded-lg border border-slate-300 text-sm"
                >
                  <option value="">개인 문서로 저장</option>
                  {departments.map((d) => (
                    <option key={d.department_id} value={d.department_id}>
                      {d.department__name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {Object.entries(selectedTemplate.latest_version.schema_json.properties).map(
                ([key, prop]) => {
                  const isReq = (
                    selectedTemplate.latest_version?.schema_json.required || []
                  ).includes(key);
                  const isTextarea = prop["x-widget"] === "textarea";
                  const binding = selectedTemplate.latest_version?.bindings_json?.[key]?.target;

                  return (
                    <div key={key} className={isTextarea ? "md:col-span-2" : ""}>
                      <label className="block text-sm font-medium text-slate-700 mb-1">
                        {prop.title || key}
                        {isReq && <span className="text-rose-600 ml-1">*</span>}
                        {binding && (
                          <span className="ml-2 text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                            누름틀: {binding}
                          </span>
                        )}
                      </label>

                      {prop.enum ? (
                        <select
                          required={isReq}
                          value={formValues[key] || ""}
                          onChange={(e) =>
                            setFormValues((prev) => ({ ...prev, [key]: e.target.value }))
                          }
                          className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm"
                        >
                          {prop.enum.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : isTextarea ? (
                        <textarea
                          required={isReq}
                          rows={4}
                          value={formValues[key] || ""}
                          onChange={(e) =>
                            setFormValues((prev) => ({ ...prev, [key]: e.target.value }))
                          }
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                        />
                      ) : (
                        <input
                          required={isReq}
                          type={
                            prop.format === "date"
                              ? "date"
                              : prop.type === "integer"
                              ? "number"
                              : "text"
                          }
                          min={prop.minimum}
                          max={prop.maximum}
                          value={formValues[key] || ""}
                          onChange={(e) =>
                            setFormValues((prev) => ({ ...prev, [key]: e.target.value }))
                          }
                          className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm"
                        />
                      )}
                    </div>
                  );
                }
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSelectedTemplate(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium cursor-pointer"
              >
                닫기
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
              >
                {submitting ? "저장 및 문서 생성 중..." : "DB 저장 및 문서 생성"}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* 작성된 구조화 제출 데이터 목록 */}
      <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
        <h2 className="font-bold text-lg text-slate-900">작성된 템플릿 데이터 ({submissions.length})</h2>
        {submissions.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">
            아직 템플릿으로 작성된 데이터가 없습니다. 위에서 템플릿을 선택해 작성해보세요.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3">제목</th>
                  <th className="py-2 px-3">템플릿</th>
                  <th className="py-2 px-3">기준 일자</th>
                  <th className="py-2 px-3">인원 / 금액</th>
                  <th className="py-2 px-3">상태</th>
                  <th className="py-2 pl-3 text-right">작업</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {submissions.map((sub) => (
                  <tr key={sub.id} className="hover:bg-slate-50">
                    <td className="py-3 pr-3 font-medium text-slate-900">{sub.title}</td>
                    <td className="py-3 px-3 text-slate-600">
                      {sub.template_name}{" "}
                      <span className="text-xs text-slate-400">v{sub.template_version_number}</span>
                    </td>
                    <td className="py-3 px-3 text-slate-600">{sub.event_date || "-"}</td>
                    <td className="py-3 px-3 text-slate-600">
                      {sub.participant_count != null ? `${sub.participant_count}명` : ""}
                      {sub.participant_count != null && sub.amount_krw != null ? " · " : ""}
                      {sub.amount_krw != null ? `${sub.amount_krw.toLocaleString("ko-KR")}원` : ""}
                      {sub.participant_count == null && sub.amount_krw == null ? "-" : ""}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`text-xs px-2 py-0.5 rounded font-semibold ${
                          sub.status === "APPROVED"
                            ? "bg-emerald-50 text-emerald-700"
                            : sub.status === "REJECTED"
                            ? "bg-rose-50 text-rose-700"
                            : sub.status === "SUBMITTED"
                            ? "bg-indigo-50 text-indigo-700"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {sub.status_label}
                      </span>
                    </td>
                    <td className="py-3 pl-3 text-right space-x-1.5 whitespace-nowrap">
                      {sub.office_document_id && (
                        <button
                          onClick={() => void onOpenOfficeDocument(sub.office_document_id!)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          에디터
                        </button>
                      )}
                      {(sub.status === "DRAFT" || sub.status === "REJECTED") && (
                        <button
                          onClick={() => setApprovalTarget(sub)}
                          className="px-2.5 py-1.5 rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          결재 상신
                        </button>
                      )}
                      {sub.approval_document_id && (!isPilot() || sub.pilot_approval) && (
                        <a
                          href={isPilot() ? `#approvals-${sub.approval_document_id}` : `/approvals/${sub.approval_document_id}/`}
                          className="px-2.5 py-1.5 rounded-lg border border-indigo-200 text-indigo-700 hover:bg-indigo-50 text-xs font-semibold inline-flex items-center gap-1"
                        >
                          결재 #{sub.approval_document_id}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {approvalTarget && (
        <ApprovalSubmitModal
          targetType="submission"
          targetId={approvalTarget.id}
          defaultTitle={approvalTarget.title}
          onSubmitted={loadAll}
          onClose={() => setApprovalTarget(null)}
        />
      )}
    </div>
  );
}
