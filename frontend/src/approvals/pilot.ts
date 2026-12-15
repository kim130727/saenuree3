import { apiRequest, isStandaloneMode } from "../api/client";
import { standaloneApi } from "../api/standaloneStore";

export const isPilot = () => isStandaloneMode() && location.hostname === "saenuree3.kim130727.workers.dev";
export const nameOf = (id: number) => "체험 " + String(id).padStart(3, "0");
export const labels = { IN_PROGRESS: "진행 중", COMPLETED: "완료", REJECTED: "반려" };
export interface Approval {
  id: number;
  author: number;
  title: string;
  body: string;
  status: keyof typeof labels;
  line: { consultants: number[]; approvers: number[]; receivers: number[] };
  decisions: { actor: number; action: "approve" | "reject"; comment: string; time: string }[];
  pending: number[];
  created_at: string;
  updated_at: string;
}
export interface Board { actor: number | null; members: number[]; documents: Approval[] }

export async function approvalRequest<T>(path: string, data: object): Promise<T> {
  const { user } = await standaloneApi.me();
  if (!user || !isPilot()) throw new Error("체험 계정으로 다시 로그인해 주세요.");
  const key = "approval-pilot-" + user.id;
  const token = localStorage.getItem(key) || crypto.randomUUID();
  localStorage.setItem(key, token);
  return apiRequest<T>("/api/approval-pilot/" + path, {
    method: "POST", headers: { "X-Approval-Client": token }, body: JSON.stringify(data),
  });
}

export async function loadBoard(register = true) {
  const board = await approvalRequest<Board>("board/", { register });
  if (board.actor) standaloneApi.updatePilotSubmissions(board.documents.filter(d => d.author === board.actor));
  return board;
}

export function folders({ actor, documents }: Board) {
  return {
    inbox: documents.filter(d => actor && d.pending.includes(actor)),
    mine: documents.filter(d => d.author === actor),
    received: documents.filter(d => actor && d.status === "COMPLETED" && d.line.receivers.includes(actor)),
    completed: documents.filter(d => d.status === "COMPLETED"),
    rejected: documents.filter(d => d.status === "REJECTED"),
    all: documents,
  };
}
