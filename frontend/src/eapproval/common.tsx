import type { ReactNode } from "react";
import { status, type Summary } from "./api";
export const primary =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer";
export const button =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer";
export const input =
  "block w-full min-w-0 bg-white rounded-lg border border-slate-300 p-2.5 outline-none focus:ring-2 focus:ring-indigo-400 text-slate-900";
export const panel = "rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 space-y-4";
export function Banner({ message }: { message: string }) {
  return message ? (
    <p role="alert" className="rounded-lg bg-rose-50 text-rose-800 p-3 break-words">
      {message}
    </p>
  ) : null;
}
export function Tag({ value }: { value: Summary["status"] }) {
  const tone = {
    DRAFT: "bg-slate-100 text-slate-700",
    IN_PROGRESS: "bg-indigo-50 text-indigo-800",
    SUBMITTED: "bg-blue-50 text-blue-800",
    COMPLETED: "bg-emerald-50 text-emerald-800",
    REJECTED: "bg-rose-50 text-rose-800",
  };
  return (
    <span className={"shrink-0 rounded-md px-2 py-1 text-xs font-semibold " + tone[value]}>
      {status[value]}
    </span>
  );
}
export function Header({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex items-center gap-3 flex-wrap">
      <h1 className="font-bold text-xl sm:text-2xl text-slate-900 mr-auto">{title}</h1>
      {children}
    </header>
  );
}
