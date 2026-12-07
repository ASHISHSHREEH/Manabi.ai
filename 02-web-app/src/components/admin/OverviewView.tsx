"use client";

import {
  Activity,
  BookOpenCheck,
  ClipboardList,
  FileStack,
  RefreshCw,
  ShieldCheck,
  Users,
} from "lucide-react";
import type { AdminOverview } from "@/components/admin/types";

interface OverviewViewProps {
  data: AdminOverview | null;
  loading: boolean;
  error: string;
  onRefresh: () => void;
}

function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function OverviewView({ data, loading, error, onRefresh }: OverviewViewProps) {
  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
        <p className="font-semibold">Couldn&apos;t load the overview.</p>
        <p className="mt-1">{error}</p>
        <button
          type="button"
          onClick={onRefresh}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Retry
        </button>
      </div>
    );
  }

  if (loading && !data) {
    return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={i}
            className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white"
          />
        ))}
      </div>
    );
  }

  if (!data) return null;

  const cards = [
    { label: "Registered students", value: data.total_students, icon: Users },
    { label: "Administrators", value: data.total_admins, icon: ShieldCheck },
    { label: "Active now", value: data.active_now, icon: Activity },
    { label: "Active questions", value: data.total_questions, icon: BookOpenCheck },
    { label: "Mock exams configured", value: data.total_exams, icon: FileStack },
    { label: "Attempts (all time)", value: data.attempts_total, icon: ClipboardList },
    { label: "Attempts (last 7 days)", value: data.attempts_last_7d, icon: ClipboardList },
  ];

  const maxExam = Math.max(1, ...data.questions_by_exam.map((e) => e.questions));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-slate-500">
          Live platform data · updated {formatWhen(data.generated_at)}
        </p>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <div
              key={c.label}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <p className="text-2xl font-bold text-[#26364B] tabular-nums">
                  {c.value}
                </p>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#647FA8]/10 text-[#647FA8]">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
              </div>
              <p className="mt-1 text-xs font-medium text-slate-500">{c.label}</p>
            </div>
          );
        })}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-bold text-[#26364B]">Questions by exam</h2>
        {data.questions_by_exam.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">
            No active questions in the bank yet.
          </p>
        ) : (
          <ul className="mt-3 space-y-2.5">
            {data.questions_by_exam.map((e) => (
              <li key={e.exam_code} className="flex items-center gap-3">
                <span className="w-16 shrink-0 text-xs font-semibold text-slate-700">
                  {e.exam_code}
                </span>
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-2.5 rounded-full bg-[#647FA8]"
                    style={{ width: `${(e.questions / maxExam) * 100}%` }}
                  />
                </div>
                <span className="w-10 shrink-0 text-right text-xs tabular-nums text-slate-600">
                  {e.questions}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
        <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
        Backend reachable · API and database responding.
      </div>
    </div>
  );
}
