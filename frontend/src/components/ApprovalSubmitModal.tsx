import { useEffect, useState, type FormEvent } from "react";
import { Send, ShieldCheck, X } from "lucide-react";
import { workspaceApi } from "../api/client";
import { standaloneApi } from "../api/standaloneStore";
import { approvalRequest, isPilot, loadBoard, nameOf } from "../approvals/pilot";

interface DirectoryUser {
  id: number;
  username: string;
  display_name: string;
  is_chair: boolean;
}

interface ApprovalSubmitModalProps {
  targetType: "submission" | "document" | "draft";
  targetId: number;
  defaultTitle: string;
  onSubmitted: () => Promise<void>;
  onClose: () => void;
}

export function ApprovalSubmitModal({
  targetType,
  targetId,
  defaultTitle,
  onSubmitted,
  onClose,
}: ApprovalSubmitModalProps) {
  const [users, setUsers] = useState<DirectoryUser[]>([]);
  const [title, setTitle] = useState(defaultTitle);
  const [approverIds, setApproverIds] = useState<number[]>([]);
  const [consultantIds, setConsultantIds] = useState<number[]>([]);
  const [receiverIds, setReceiverIds] = useState<number[]>([]);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const pilot = isPilot();
  const [requestId] = useState(() => pilot ? crypto.randomUUID() : "");

  async function directory() {
    try {
      if (!pilot) { setUsers((await workspaceApi.userDirectory()).users); return; }
      const { members, actor } = await loadBoard();
      setUsers(members.map(id => ({ id, username: nameOf(id), is_chair: false,
        display_name: nameOf(id) + (actor === id ? " (나)" : "") })));
      setError("");
    } catch { setError("참여자 목록을 불러오지 못했습니다."); }
  }
  useEffect(() => { void directory(); }, []);

  const toggleId = (list: number[], setList: (next: number[]) => void, id: number) => {
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (approverIds.length === 0 && consultantIds.length === 0) {
      setError("최소 1명 이상의 결재자 또는 협의자를 선택하세요.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      if (pilot) {
        const ids = [...consultantIds, ...approverIds, ...receiverIds];
        if (ids.length > 20 || ids.length !== new Set(ids).size) {
          setError("한 사람은 한 역할만 선택할 수 있습니다. 최대 20명까지 지정하세요.");
          return;
        }
        if (!title.trim() || !note.trim()) { setError("결재 제목과 기안 내용을 입력하세요."); return; }
        const submitted = await approvalRequest<{ id: number }>("submit/", {
          title, body: note, consultants: consultantIds, approvers: approverIds,
          receivers: receiverIds, request_id: requestId,
        });
        if (targetType === "submission") standaloneApi.linkPilotSubmission(targetId, submitted.id);
        if (new URLSearchParams(location.search).has("editorDocId")) {
          window.alert("결재 #" + submitted.id + " 상신 완료 · 전자결재의 내 기안 문서에서 확인하세요.");
        } else {
          location.hash = "#approvals-" + submitted.id;
        }
        onClose();
        void onSubmitted().catch(() => {});
        return;
      } else if (targetType === "submission") {
        await workspaceApi.submitSubmissionForApproval(targetId, {
          title: title.trim(),
          consultants: consultantIds,
          approvers: approverIds,
          receivers: receiverIds,
          note,
        });
      } else {
        await workspaceApi.submitDocumentForApproval(targetId, {
          title: title.trim(),
          consultants: consultantIds,
          approvers: approverIds,
          receivers: receiverIds,
          content: note,
        });
      }
      await onSubmitted();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "전자결재 상신에 실패했습니다.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-xl w-full p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Send className="w-5 h-5 text-indigo-600" />
            {pilot ? "새 결재 상신" : "전자결재 상신 (승인 스냅샷 고정)"}
          </h2>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-100 text-xs text-indigo-800 flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
          {pilot ? <span>
            공개 체험용입니다. 가상 정보만 입력하세요. 제목과 기안 내용만 전달하며 원본 파일은 첨부되지 않습니다.
            <a href="/approvals/new/" className="block font-bold underline my-1">첨부파일·회수·재상신이 가능한 회원 기안 열기 →</a>
            다른 브라우저에서도 전자결재를 열면 참여자가 표시됩니다.
            <button type="button" className="ml-1 underline" onClick={() => void directory()}>참여자 새로고침</button>
          </span> : <span>
            상신 시점의 문서 버전, SHA-256 해시, 입력값 스냅샷이 불변 기록으로 확정되어 기존{" "}
            <code>eapproval</code> 결재선에 전달됩니다.
          </span>}
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">결재 제목</label>
            <input
              required
              aria-label="결재 제목"
              maxLength={pilot ? 160 : undefined}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <UserPickerSection
            label="결재자 (순차 결재)"
            users={users}
            selected={approverIds}
            onToggle={(id) => toggleId(approverIds, setApproverIds, id)}
          />

          <UserPickerSection
            label="협의자 (동시 협의, 선택)"
            users={users}
            selected={consultantIds}
            onToggle={(id) => toggleId(consultantIds, setConsultantIds, id)}
          />

          <UserPickerSection
            label="수신/열람자 (완료 후 열람, 선택)"
            users={users}
            selected={receiverIds}
            onToggle={(id) => toggleId(receiverIds, setReceiverIds, id)}
          />

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">{pilot ? "기안 내용" : "기안 메모 (선택)"}</label>
            <textarea
              aria-label={pilot ? "기안 내용" : "기안 메모"}
              required={pilot}
              maxLength={pilot ? 4000 : undefined}
              rows={pilot ? 4 : 2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={pilot ? "목적, 일정, 요청 사항을 입력하세요." : "결재자에게 전달할 안내 사항을 입력하세요."}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium cursor-pointer"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
            >
              {loading ? "상신 중..." : "결재 상신"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function UserPickerSection({
  label,
  users,
  selected,
  onToggle,
}: {
  label: string;
  users: DirectoryUser[];
  selected: number[];
  onToggle: (id: number) => void;
}) {
  return (
    <div>
      <div className="text-xs font-semibold text-slate-700 mb-1.5">
        {label} ({selected.length}명 선택)
      </div>
      <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 rounded-lg border border-slate-200 bg-slate-50">
        {users.map((u) => {
          const active = selected.includes(u.id);
          return (
            <button
              key={u.id}
              aria-pressed={active}
              type="button"
              onClick={() => onToggle(u.id)}
              className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                active
                  ? "bg-indigo-600 text-white border-indigo-600"
                  : "bg-white text-slate-700 border-slate-300 hover:border-indigo-400"
              }`}
            >
              {active && label.startsWith("결재자") && (selected.indexOf(u.id) + 1) + ". "}{u.display_name}
              {u.is_chair ? " (위원장)" : ""}
            </button>
          );
        })}
      </div>
    </div>
  );
}
