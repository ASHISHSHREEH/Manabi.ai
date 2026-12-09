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
import { StatsCard } from "@/components/admin/StatsCard";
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
      <div className="glass-card rounded-2xl border-rose-500/30 bg-rose-500/10 p-5 text-sm text-rose-200">
        <p className="font-semibold">Couldn&apos;t load the overview.</p>
        <p className="mt-1 text-rose-200/80">{error}</p>
        <button
          type="button"
          onClick={onRefresh}
          className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-100 hover:bg-rose-500/30"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Retry
        </button>
      </div>
    );
  }

  if (loading && !data) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 7 }).map((_, i) => (
          <div key={i} className="glass-card h-32 animate-pulse rounded-2xl" />
        ))}
      </div>
    );
  }

  if (!data) return null;

  const recentShare =
    data.attempts_total > 0
      ? `${Math.round((data.attempts_last_7d / data.attempts_total) * 100)}% in last 7d`
      : undefined;

  const cards = [
    {
      title: "Registered students",
      value: data.total_students,
      badge: "Student accounts",
      icon: Users,
      gradient: "from-indigo-500 to-violet-500",
    },
    {
      title: "Administrators",
      value: data.total_admins,
      badge: "MFA protected",
      icon: ShieldCheck,
      gradient: "from-violet-500 to-fuchsia-500",
    },
    {
      title: "Active now",
      value: data.active_now,
      badge: "Live sessions",
      icon: Activity,
      gradient: "from-emerald-500 to-teal-500",
    },
    {
      title: "Active questions",
      value: data.total_questions,
      badge: "Published bank",
      icon: BookOpenCheck,
      gradient: "from-sky-500 to-blue-600",
    },
    {
      title: "Mock exams",
      value: data.total_exams,
      badge: "Blueprints live",
      icon: FileStack,
      gradient: "from-amber-500 to-orange-500",
    },
    {
      title: "Attempts (all time)",
      value: data.attempts_total,
      badge: recentShare,
      icon: ClipboardList,
      gradient: "from-cyan-500 to-indigo-500",
    },
    {
      title: "Attempts (7 days)",
      value: data.attempts_last_7d,
      badge: "Trailing week",
      icon: ClipboardList,
      gradient: "from-pink-500 to-rose-500",
    },
  ];

  const maxExam = Math.max(1, ...data.questions_by_exam.map((e) => e.questions));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-white/50">
          Live platform data · updated {formatWhen(data.generated_at)}
        </p>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/80 hover:bg-white/10 hover:text-white disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <StatsCard
            key={c.title}
            title={c.title}
            value={c.value}
            badge={c.badge}
            icon={c.icon}
            gradient={c.gradient}
          />
        ))}
      </div>

      <div className="glass-card rounded-2xl p-6">
        <h2 className="text-sm font-bold text-white">Questions by exam</h2>
        {data.questions_by_exam.length === 0 ? (
          <p className="mt-3 text-sm text-white/50">
            No active questions in the bank yet.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {data.questions_by_exam.map((e) => (
              <li key={e.exam_code} className="flex items-center gap-3">
                <span className="w-16 shrink-0 text-xs font-semibold text-white/80">
                  {e.exam_code}
                </span>
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-2.5 rounded-full bg-gradient-to-r from-indigo-500 to-violet-400"
                    style={{ width: `${(e.questions / maxExam) * 100}%` }}
                  />
                </div>
                <span className="w-12 shrink-0 text-right text-xs tabular-nums text-white/70">
                  {e.questions}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="glass-card flex items-center gap-2.5 rounded-2xl border-emerald-500/25 bg-emerald-500/10 p-4 text-sm text-emerald-300">
        <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-sm shadow-emerald-400" aria-hidden="true" />
        Backend reachable · API and database responding.
      </div>
    </div>
  );
}
