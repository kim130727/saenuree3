import { useCallback, useEffect, useState } from "react";
import { Plus, Search, Upload, Users, X } from "lucide-react";
type ApiRequest = <T>(path: string, init?: RequestInit) => Promise<T>;
type MeResponse = { user: { display_name: string; roles: string[] } | null };

interface MemberItem {
  id: number;
  member_no: string;
  user_id: number | null;
  name: string;
  phone: string;
  email: string;
  position: string;
  status: string;
  status_label: string;
  gender: string;
  is_minor: boolean;
  registered_at: string | null;
}

interface MemberDetail extends MemberItem {
  birth_date: string | null;
  address: string;
  note: string;
  households: Array<{
    id: number;
    household_no: string;
    display_name: string;
    relation_label: string;
  }>;
  groups: Array<{
    id: number;
    group_name: string;
    role_label: string;
  }>;
  departments: Array<{
    id: number;
    department_name: string;
    role: string;
  }>;
  histories: Array<{
    id: number;
    event_type_label: string;
    event_date: string;
    note: string;
  }>;
}

interface MembersListResponse {
  can_manage: boolean;
  can_import: boolean;
  summary: {
    total_members?: number;
    active_members?: number;
    newcomers?: number;
    households?: number;
    groups?: number;
  };
  pagination: { page: number; page_size: number; total: number };
  members: MemberItem[];
}

interface ImportBatchResponse {
  batch: {
    id: number;
    filename: string;
    status: string;
    summary: {
      total_rows: number;
      valid_rows: number;
      duplicate_rows: number;
      error_rows: number;
    };
  };
}

function getCsrfToken(): string {
  const match = document.cookie.match(/(^| )csrftoken=([^;]+)/);
  return match ? decodeURIComponent(match[2]) : "";
}

export default function MembersWorkspace({ me, apiRequest }: { me: MeResponse; apiRequest: ApiRequest }) {
  const [data, setData] = useState<MembersListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [selected, setSelected] = useState<MemberDetail | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newPosition, setNewPosition] = useState("성도");
  const [newStatus, setNewStatus] = useState("ACTIVE");
  const [newIsMinor, setNewIsMinor] = useState(false);

  const [stagedBatch, setStagedBatch] = useState<ImportBatchResponse["batch"] | null>(null);
  const [subTab, setSubTab] = useState<"members" | "attendance" | "pastoral">("members");
  const [sessions, setSessions] = useState<
    Array<{ id: number; title: string; event_date: string; session_type_label: string; present_count: number; total_count: number }>
  >([]);
  const [attTitle, setAttTitle] = useState("");
  const [cares, setCares] = useState<
    Array<{ id: number; member_name: string; care_type_label: string; visibility_label: string; event_date: string; protected_note: string }>
  >([]);
  const [careMemberId, setCareMemberId] = useState("");
  const [careNote, setCareNote] = useState("");

  const loadMembers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (statusFilter) params.set("status", statusFilter);
      const res = await apiRequest<MembersListResponse>(
        `/api/v1/members/${params.toString() ? `?${params.toString()}` : ""}`,
      );
      setData(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "교적 목록을 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, [query, statusFilter]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  const loadAttendance = useCallback(async () => {
    try {
      const res = await apiRequest<{
        sessions: Array<{
          id: number;
          title: string;
          event_date: string;
          session_type_label: string;
          present_count: number;
          total_count: number;
        }>;
      }>("/api/v1/members/attendance/");
      setSessions(res.sessions);
    } catch (e) {
      setError(e instanceof Error ? e.message : "출석 목록을 불러오지 못했습니다.");
    }
  }, []);

  const loadPastoral = useCallback(async () => {
    try {
      const res = await apiRequest<{
        cares: Array<{
          id: number;
          member_name: string;
          care_type_label: string;
          visibility_label: string;
          event_date: string;
          protected_note: string;
        }>;
      }>("/api/v1/members/pastoral-care/");
      setCares(res.cares);
    } catch (e) {
      setError(e instanceof Error ? e.message : "목양 기록 열람 권한이 없거나 조회에 실패했습니다.");
    }
  }, []);

  useEffect(() => {
    if (subTab === "attendance") void loadAttendance();
    if (subTab === "pastoral") void loadPastoral();
  }, [subTab, loadAttendance, loadPastoral]);

  async function handleCreateAttendance(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      await apiRequest("/api/v1/members/attendance/", {
        method: "POST",
        body: JSON.stringify({
          title: attTitle,
          session_type: "WORSHIP",
          records: (data?.members || []).slice(0, 50).map((m) => ({ member_id: m.id, status: "PRESENT" })),
        }),
      });
      setAttTitle("");
      setNotice("출석 모임이 기록되었습니다.");
      await loadAttendance();
    } catch (err) {
      setError(err instanceof Error ? err.message : "출석 기록에 실패했습니다.");
    }
  }

  async function handleCreateCare(e: React.FormEvent) {
    e.preventDefault();
    if (!careMemberId) return;
    setError("");
    setNotice("");
    try {
      await apiRequest("/api/v1/members/pastoral-care/", {
        method: "POST",
        body: JSON.stringify({
          member_id: Number(careMemberId),
          care_type: "VISIT",
          visibility: "PASTOR_ONLY",
          protected_note: careNote,
        }),
      });
      setCareNote("");
      setNotice("목양 기록이 제한 열람으로 저장되었습니다.");
      await loadPastoral();
    } catch (err) {
      setError(err instanceof Error ? err.message : "목양 기록 저장에 실패했습니다.");
    }
  }

  async function openDetail(id: number) {
    setError("");
    try {
      const res = await apiRequest<{ member: MemberDetail }>(`/api/v1/members/${id}/`);
      setSelected(res.member);
    } catch (e) {
      setError(e instanceof Error ? e.message : "교적 상세를 열 수 없습니다.");
    }
  }

  async function handleCreateMember(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      await apiRequest("/api/v1/members/", {
        method: "POST",
        body: JSON.stringify({
          name: newName,
          phone: newPhone,
          position: newPosition,
          status: newStatus,
          is_minor: newIsMinor,
        }),
      });
      setNewName("");
      setNewPhone("");
      setNewPosition("성도");
      setNewIsMinor(false);
      setShowCreate(false);
      setNotice("성도 교적이 등록되었습니다.");
      await loadMembers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "교적 등록에 실패했습니다.");
    }
  }

  async function handleStageImport(file: File) {
    setError("");
    setNotice("");
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/v1/members/imports/", {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRFToken": getCsrfToken() },
        body: form,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.detail || "가져오기 스테이징 실패");
      setStagedBatch(json.batch);
      setNotice(`파일 스테이징 완료: 신규 ${json.batch.summary.valid_rows}건, 중복 ${json.batch.summary.duplicate_rows}건, 오류 ${json.batch.summary.error_rows}건`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "교적 파일 업로드에 실패했습니다.");
    }
  }

  async function handleApplyImport() {
    if (!stagedBatch) return;
    setError("");
    try {
      const res = await apiRequest<{ created: number; skipped: number }>(
        `/api/v1/members/imports/${stagedBatch.id}/apply/`,
        { method: "POST" },
      );
      setNotice(`교적 반영 완료: 신규 등록 ${res.created}건, 건너뜀 ${res.skipped}건`);
      setStagedBatch(null);
      await loadMembers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "교적 반영에 실패했습니다.");
    }
  }

  return (
    <div className="space-y-6">
      <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-indigo-600" />
            <div>
              <h1 className="text-xl font-bold">교적관리 · 회원 및 조직 (Hanabok Members)</h1>
              <p className="text-xs text-slate-500">
                현재 로그인: {me.user?.display_name ?? "-"} ({me.user?.roles.join(", ") ?? "-"})
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <a href="/accounts/profiles/" className="text-sm text-indigo-600 hover:underline px-2 py-1">
              기존 회원/교육 관리 →
            </a>
            {data?.can_manage && (
              <button
                type="button"
                onClick={() => setShowCreate((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
              >
                <Plus className="w-4 h-4" /> 성도 등록
              </button>
            )}
            {data?.can_import && (
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
                <Upload className="w-4 h-4" /> CSV/XLSX 가져오기
                <input
                  type="file"
                  accept=".csv,.xlsx"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleStageImport(f);
                    e.currentTarget.value = "";
                  }}
                />
              </label>
            )}
          </div>
        </div>

        {error && <div className="p-3 rounded-xl bg-rose-50 text-rose-700 text-sm">{error}</div>}
        {notice && <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 text-sm">{notice}</div>}

        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          {(
            [
              ["members", "교적 · 가족 · 조직"],
              ["attendance", "출석 관리"],
              ["pastoral", "목양 · 심방 (제한)"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setError("");
                setSubTab(key);
              }}
              className={`px-3 py-1.5 rounded-xl text-sm font-medium ${
                subTab === key
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {subTab === "attendance" && (
          <div className="space-y-4">
            <form onSubmit={handleCreateAttendance} className="flex flex-wrap gap-2">
              <input
                required
                value={attTitle}
                onChange={(e) => setAttTitle(e.target.value)}
                placeholder="출석 모임명 (예: 주일 2부 예배)"
                className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
              >
                출석 일괄 생성
              </button>
            </form>
            <div className="space-y-2">
              {sessions.length === 0 ? (
                <p className="text-sm text-slate-400 py-4 text-center">기록된 출석 모임이 없습니다.</p>
              ) : (
                sessions.map((s) => (
                  <div
                    key={s.id}
                    className="p-3 rounded-xl border border-slate-200 flex items-center justify-between text-sm"
                  >
                    <div>
                      <span className="font-semibold text-slate-900">{s.title}</span>{" "}
                      <span className="text-xs text-slate-500">
                        ({s.event_date} · {s.session_type_label})
                      </span>
                    </div>
                    <span className="text-xs font-semibold text-indigo-700">
                      출석 {s.present_count} / {s.total_count}명
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {subTab === "pastoral" && (
          <div className="space-y-4">
            <form onSubmit={handleCreateCare} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <select
                required
                value={careMemberId}
                onChange={(e) => setCareMemberId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              >
                <option value="">대상 성도 선택 *</option>
                {(data?.members || []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.member_no})
                  </option>
                ))}
              </select>
              <input
                required
                value={careNote}
                onChange={(e) => setCareNote(e.target.value)}
                placeholder="심방/기도제목 기록 (목회자 전용) *"
                className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
              >
                제한 기록 저장
              </button>
            </form>
            <div className="space-y-2">
              {cares.length === 0 ? (
                <p className="text-sm text-slate-400 py-4 text-center">열람 가능한 목양 기록이 없습니다.</p>
              ) : (
                cares.map((c) => (
                  <div key={c.id} className="p-3 rounded-xl border border-slate-200 text-sm space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">
                        {c.member_name} · {c.care_type_label}
                      </span>
                      <span className="text-xs text-slate-500">
                        {c.event_date} · {c.visibility_label}
                      </span>
                    </div>
                    <p className="text-slate-700">{c.protected_note}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {subTab === "members" && (
          <>

        {stagedBatch && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-sm">
            <div>
              <strong>가져오기 검토 대기:</strong> {stagedBatch.filename} · 전체 {stagedBatch.summary.total_rows}행 / 신규{" "}
              {stagedBatch.summary.valid_rows} / 중복 {stagedBatch.summary.duplicate_rows} / 오류{" "}
              {stagedBatch.summary.error_rows}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleApplyImport}
                className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-medium hover:bg-amber-700"
              >
                유효 행 반영
              </button>
              <button
                type="button"
                onClick={() => setStagedBatch(null)}
                className="px-3 py-1.5 rounded-lg border border-amber-300 text-amber-800"
              >
                닫기
              </button>
            </div>
          </div>
        )}

        {data?.can_manage && data.summary && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              ["전체 교적", data.summary.total_members ?? 0],
              ["재적", data.summary.active_members ?? 0],
              ["새가족", data.summary.newcomers ?? 0],
              ["가정(세대)", data.summary.households ?? 0],
              ["목장/그룹", data.summary.groups ?? 0],
            ].map(([label, val]) => (
              <div key={String(label)} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">{label}</div>
                <div className="text-lg font-bold text-slate-900">{val}</div>
              </div>
            ))}
          </div>
        )}

        {showCreate && (
          <form onSubmit={handleCreateMember} className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-5 gap-3">
            <input
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="성명 *"
              className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
            />
            <input
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="연락처"
              className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
            />
            <input
              value={newPosition}
              onChange={(e) => setNewPosition(e.target.value)}
              placeholder="직분 (성도/집사 등)"
              className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
            />
            <select
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
            >
              <option value="ACTIVE">재적</option>
              <option value="NEWCOMER">새가족</option>
              <option value="DORMANT">휴면</option>
            </select>
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <input type="checkbox" checked={newIsMinor} onChange={(e) => setNewIsMinor(e.target.checked)} />
                아동
              </label>
              <button
                type="submit"
                className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
              >
                저장
              </button>
            </div>
          </form>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="성명, 교적번호, 직분 검색..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
          >
            <option value="">전체 상태</option>
            <option value="ACTIVE">재적</option>
            <option value="NEWCOMER">새가족</option>
            <option value="DORMANT">휴면</option>
            <option value="TRANSFERRED">이명</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-left text-slate-500">
                <th className="py-2 pr-3">교적번호</th>
                <th className="py-2 pr-3">성명</th>
                <th className="py-2 pr-3">직분</th>
                <th className="py-2 pr-3">상태</th>
                <th className="py-2 pr-3">연락처</th>
                <th className="py-2">등록일</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-400">
                    불러오는 중...
                  </td>
                </tr>
              ) : !data || data.members.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-400">
                    표시할 교적 정보가 없습니다.
                  </td>
                </tr>
              ) : (
                data.members.map((m) => (
                  <tr
                    key={m.id}
                    onClick={() => void openDetail(m.id)}
                    className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="py-2.5 pr-3 font-mono text-xs text-slate-600">{m.member_no}</td>
                    <td className="py-2.5 pr-3 font-medium text-slate-900">
                      {m.name} {m.is_minor && <span className="text-xs text-amber-600">(아동)</span>}
                    </td>
                    <td className="py-2.5 pr-3">{m.position}</td>
                    <td className="py-2.5 pr-3">
                      <span className="px-2 py-0.5 rounded-full text-xs bg-indigo-50 text-indigo-700">
                        {m.status_label}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600">{m.is_minor ? "보호됨" : m.phone || "-"}</td>
                    <td className="py-2.5 text-slate-500">{m.registered_at || "-"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
          </>
        )}
      </section>

      {selected && (
        <section className="bg-white rounded-2xl border border-indigo-200 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold">
                개인 교적카드 — {selected.name} ({selected.member_no})
              </h2>
              <p className="text-xs text-slate-500">
                직분: {selected.position} · 상태: {selected.status_label} · 등록일: {selected.registered_at || "-"}
              </p>
            </div>
            <button type="button" onClick={() => setSelected(null)} className="p-1.5 rounded-lg hover:bg-slate-100">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
            <div className="p-3 rounded-xl bg-slate-50">
              <div className="font-semibold text-slate-700 mb-1">가족/세대</div>
              {selected.households.length === 0
                ? "미등록"
                : selected.households.map((h) => (
                    <div key={h.id}>
                      {h.display_name} ({h.relation_label})
                    </div>
                  ))}
            </div>
            <div className="p-3 rounded-xl bg-slate-50">
              <div className="font-semibold text-slate-700 mb-1">목장/그룹</div>
              {selected.groups.length === 0
                ? "미배정"
                : selected.groups.map((g) => (
                    <div key={g.id}>
                      {g.group_name} ({g.role_label})
                    </div>
                  ))}
            </div>
            <div className="p-3 rounded-xl bg-slate-50">
              <div className="font-semibold text-slate-700 mb-1">최근 교적 이력</div>
              {selected.histories.length === 0
                ? "이력 없음"
                : selected.histories.slice(0, 5).map((h) => (
                    <div key={h.id} className="text-xs text-slate-600">
                      {h.event_date} · {h.event_type_label} {h.note ? `(${h.note})` : ""}
                    </div>
                  ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
