import { useEffect, useState, type FormEvent } from "react";
import { ExternalLink, FileText, Info, Plus, Video } from "lucide-react";
import { workspaceApi } from "../api/client";
import type { DepartmentMembershipInfo } from "../types/workspace";

interface MeetingWorkspaceProps {
  departments: DepartmentMembershipInfo[];
  onGoToMinutesTemplate: () => void;
}

export function MeetingWorkspace({
  departments,
  onGoToMinutesTemplate,
}: MeetingWorkspaceProps) {
  const [meetings, setMeetings] = useState<
    Awaited<ReturnType<typeof workspaceApi.listMeetings>>["meetings"]
  >([]);
  const [caps, setCaps] = useState<
    Awaited<ReturnType<typeof workspaceApi.meetingCapabilities>>["capabilities"] | null
  >(null);
  const [title, setTitle] = useState("");
  const [meetingType, setMeetingType] = useState("COMMITTEE");
  const [deptId, setDeptId] = useState(departments[0] ? String(departments[0].department_id) : "");
  const [startAt, setStartAt] = useState(new Date().toISOString().slice(0, 16));
  const [joinUrl, setJoinUrl] = useState("");
  const [agenda, setAgenda] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadAll = async () => {
    const [mRes, cRes] = await Promise.all([
      workspaceApi.listMeetings(),
      workspaceApi.meetingCapabilities(),
    ]);
    setMeetings(mRes.meetings);
    setCaps(cRes.capabilities);
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setMessage("");
    try {
      await workspaceApi.createMeeting({
        title,
        meeting_type: meetingType,
        department_id: deptId ? Number(deptId) : null,
        start_at: startAt,
        join_url: joinUrl,
        agenda,
      });
      setTitle("");
      setJoinUrl("");
      setAgenda("");
      setMessage("네이버 웨일온 온라인 회의가 등록되었습니다.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "회의 등록 실패");
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Video className="w-5 h-5 text-indigo-600" />
            Hanabok Meeting — 네이버 웨일온 온라인 화상회의
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            비공개 회의 링크는 로그인한 권한자(부서 소속)에게만 표시되며 공개 홈페이지에 노출되지 않습니다.
          </p>
        </div>

        {caps && (
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-start gap-2">
            <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
            <span>
              <strong>{caps.display_name} 어댑터 지원 범위:</strong> 공식 참여 링크 연동(지원) ·
              회의 자동 생성/내부 임베드/출석 API(미지원 — 공식 웨일온 링크로 안전하게 참여)
            </span>
          </div>
        )}

        {message && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">
            {message}
          </div>
        )}
        {error && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
            {error}
          </div>
        )}

        <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="회의명 * (예: 청년부 임원 회의)"
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
          <select
            value={meetingType}
            onChange={(e) => setMeetingType(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          >
            <option value="PASTORAL">교역자 회의</option>
            <option value="CHAIR">위원장 회의</option>
            <option value="COMMITTEE">위원회 회의</option>
            <option value="BIBLE_STUDY">온라인 성경공부</option>
            <option value="PRAYER">온라인 기도모임</option>
            <option value="SMALL_GROUP">소그룹 모임</option>
            <option value="EDUCATION">교육/새가족</option>
            <option value="MISSION">선교사 온라인 만남</option>
          </select>
          <input
            type="datetime-local"
            required
            value={startAt}
            onChange={(e) => setStartAt(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
          <input
            required
            type="url"
            value={joinUrl}
            onChange={(e) => setJoinUrl(e.target.value)}
            placeholder="공식 웨일온 링크 * (https://whaleon.us/...)"
            className="md:col-span-2 px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
          <select
            value={deptId}
            onChange={(e) => setDeptId(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          >
            <option value="">전체 성도/공용</option>
            {departments.map((d) => (
              <option key={d.department_id} value={d.department_id}>
                {d.department__name} 전용
              </option>
            ))}
          </select>
          <textarea
            rows={2}
            value={agenda}
            onChange={(e) => setAgenda(e.target.value)}
            placeholder="회의 안건 및 준비 사항 (선택)"
            className="md:col-span-2 px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            회의 일정 등록
          </button>
        </form>
      </section>

      <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
        <h2 className="font-bold text-lg">예정 및 최근 온라인 회의 ({meetings.length})</h2>
        {meetings.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">등록된 온라인 회의가 없습니다.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {meetings.map((m) => (
              <li key={m.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-900">
                    [{m.meeting_type_label}] {m.title}
                  </div>
                  <div className="text-xs text-slate-500">
                    {new Date(m.start_at).toLocaleString("ko-KR")} · 진행: {m.host}
                    {m.department ? ` · ${m.department.name} 전용` : ""}
                  </div>
                  {m.agenda && <p className="text-xs text-slate-600 mt-1">{m.agenda}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={onGoToMinutesTemplate}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    회의록 작성
                  </button>
                  <a
                    href={m.join_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                  >
                    웨일온 참여 <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
