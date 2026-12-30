"use client";

import {
  Activity,
  BellOff,
  BookOpenCheck,
  CalendarCheck,
  ClipboardList,
  FileStack,
  RefreshCw,
  ShieldCheck,
  Users,
} from "lucide-react";
import { RecentAnswers } from "@/components/admin/RecentAnswers";
import { StatsCard } from "@/components/admin/StatsCard";
import { StudentRoster } from "@/components/admin/StudentRoster";
import type { AdminOverview, StudentGroup } from "@/components/admin/types";

interface OverviewViewProps {
  data: AdminOverview | null;
  loading: boolean;
  error: string;
  onRefresh: () => void;
  token: string;
  onViewStudent: (userId: string) => void;
  onShowStudents: (group: StudentGroup) => void;
  onNavigate: (key: string) => void;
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

export function OverviewView({
  data,
  loading,
  error,
  onRefresh,
  token,
  onViewStudent,
  onShowStudents,
  onNavigate,
}: OverviewViewProps) {
  if (error) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
        <p className="font-semibold">Couldn&apos;t load the overview.</p>
        <p className="mt-1 text-rose-700">{error}</p>
        <button
          type="button"
          onClick={onRefresh}
          className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Retry
        </button>
      </div>
    );
  }

  if (loading && !data) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="admin-card h-32 animate-pulse rounded-2xl" />
        ))}
      </div>
    );
  }

  if (!data) return null;

  const studentCards = [
    {
      title: "Registered students",
      value: data.total_students,
      badge: "See everyone",
      icon: Users,
      onClick: () => onShowStudents("all"),
    },
    {
      title: "Active now",
      value: data.active_now,
      badge: "Last 15 minutes",
      icon: Activity,
      onClick: () => onShowStudents("active_now"),
    },
    {
      title: "Studied in 24 hours",
      value: data.studied_today,
      badge: "Practice or mock",
      icon: CalendarCheck,
      onClick: () => onShowStudents("studied_today"),
    },
    {
      title: "Quiet students",
      value: data.quiet_students,
      badge: "3 days or more",
      icon: BellOff,
      onClick: () => onShowStudents("quiet"),
    },
  ];
  const platformCards = [
    {
      title: "Mocks started",
      value: data.attempts_total,
      badge: `${data.attempts_last_7d} in the last 7 days`,
      icon: ClipboardList,
      onClick: () => onNavigate("mock"),
    },
    {
      title: "Active questions",
      value: data.total_questions,
      badge: "Published bank",
      icon: BookOpenCheck,
      onClick: () => onNavigate("questions"),
    },
    {
      title: "Exam levels",
      value: data.total_exams,
      badge: `${data.questions_by_exam.length} have questions`,
      icon: FileStack,
      onClick: () => onNavigate("levels"),
    },
    {
      title: "Administrators",
      value: data.total_admins,
      badge: "MFA protected",
      icon: ShieldCheck,
      onClick: () => onNavigate("users"),
    },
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
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {studentCards.map((c) => (
          <StatsCard key={c.title} {...c} />
        ))}
      </div>

      <StudentRoster
        token={token}
        refreshKey={data.generated_at}
        onViewStudent={onViewStudent}
        onShowAll={() => onShowStudents("all")}
      />
      <RecentAnswers
        token={token}
        refreshKey={data.generated_at}
        onViewStudent={onViewStudent}
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {platformCards.map((c) => (
          <StatsCard key={c.title} {...c} />
        ))}
      </div>

      <div className="admin-card rounded-2xl p-6">
        <h2 className="text-sm font-bold text-nav">Questions by exam</h2>
        {data.questions_by_exam.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">
            No active questions in the bank yet.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {data.questions_by_exam.map((e) => (
              <li key={e.exam_code} className="flex items-center gap-3">
                <span className="w-16 shrink-0 text-xs font-semibold text-slate-700">
                  {e.exam_code}
                </span>
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-2.5 rounded-full bg-nav"
                    style={{ width: `${(e.questions / maxExam) * 100}%` }}
                  />
                </div>
                <span className="w-12 shrink-0 text-right text-xs font-medium tabular-nums text-slate-600">
                  {e.questions}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-800">
        <span className="h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />
        Backend reachable · API and database responding.
      </div>
    </div>
  );
}
