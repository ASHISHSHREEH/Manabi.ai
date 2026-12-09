"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Award,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Info,
  RefreshCw,
  UserPlus,
  Users,
} from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import { StatsCard } from "@/components/admin/StatsCard";
import type { AdminAnalytics } from "@/components/admin/types";

interface AnalyticsViewProps {
  token: string;
}

const RANGES = [7, 30, 90] as const;

export function AnalyticsView({ token }: AnalyticsViewProps) {
  const [data, setData] = useState<AdminAnalytics | null>(null);
  const [days, setDays] = useState<number>(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(
    async (window: number) => {
      setLoading(true);
      setError("");
      try {
        const d = await adminRequest<AdminAnalytics>(
          `/api/v1/admin/analytics?days=${window}`,
          token,
        );
        setData(d);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load analytics.");
      } finally {
        setLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    load(days);
  }, [load, days]);

  const cards = data
    ? [
        {
          title: "Registered students",
          value: data.registered_students,
          badge: "Total accounts",
          icon: Users,
          gradient: "from-indigo-500 to-violet-500",
        },
        {
          title: `New sign-ups (${data.window_days}d)`,
          value: data.new_registrations,
          badge: "Window growth",
          icon: UserPlus,
          gradient: "from-sky-500 to-blue-600",
        },
        {
          title: `Active students (${data.window_days}d)`,
          value: data.active_students,
          badge: "Answered ≥1 Q",
          icon: Activity,
          gradient: "from-emerald-500 to-teal-500",
        },
        {
          title: `Questions (${data.window_days}d)`,
          value: data.questions_answered,
          badge: `${data.questions_correct} correct`,
          icon: CheckCircle2,
          gradient: "from-cyan-500 to-indigo-500",
        },
        {
          title: "Accuracy",
          value: `${data.accuracy_pct}%`,
          badge: "Registered study",
          icon: Award,
          gradient: "from-amber-500 to-orange-500",
        },
        {
          title: `Mocks started (${data.window_days}d)`,
          value: data.mock_started,
          badge: "Timed sessions",
          icon: ClipboardList,
          gradient: "from-violet-500 to-fuchsia-500",
        },
        {
          title: `Mocks completed (${data.window_days}d)`,
          value: data.mock_completed,
          badge: `${data.completion_rate}% completion`,
          icon: ClipboardCheck,
          gradient: "from-pink-500 to-rose-500",
        },
      ]
    : [];

  const maxAnswered = data
    ? Math.max(1, ...data.activity_by_day.map((d) => d.answered))
    : 1;
  const maxSection = data
    ? Math.max(1, ...data.top_sections.map((s) => s.attempts))
    : 1;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setDays(r)}
              className={`cursor-pointer rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-all ${
                days === r
                  ? "bg-gradient-to-r from-indigo-500 to-violet-500 text-white shadow-md shadow-indigo-500/25"
                  : "border border-white/10 bg-white/5 text-white/70 hover:bg-white/10 hover:text-white"
              }`}
            >
              {r} days
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => load(days)}
          disabled={loading}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/80 hover:bg-white/10 hover:text-white disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {error && (
        <p className="rounded-xl border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-sm font-medium text-rose-200">
          {error}
        </p>
      )}

      {/* Honest measurement note — guests persist nothing server-side. */}
      <div className="glass-card flex items-start gap-2.5 rounded-2xl border-amber-400/25 bg-amber-500/10 p-3.5 text-xs text-amber-200">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
        <span>
          Metrics cover <strong>registered students</strong> only. <strong>Active</strong>{" "}
          = answered ≥1 question in the period. Guest usage is not tracked server-side, so
          no guest numbers are estimated.
        </span>
      </div>

      {loading && !data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="glass-card h-32 animate-pulse rounded-2xl" />
          ))}
        </div>
      ) : data ? (
        <>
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
            <h2 className="text-sm font-bold text-white">Questions answered per day</h2>
            {data.questions_answered === 0 ? (
              <p className="mt-3 text-sm text-white/50">
                No study activity recorded in this period.
              </p>
            ) : (
              <div className="mt-4 flex h-40 items-end gap-1">
                {data.activity_by_day.map((d) => (
                  <div
                    key={d.date}
                    className="flex flex-1 flex-col items-center justify-end"
                    title={`${d.date}: ${d.answered} answered, ${d.correct} correct`}
                  >
                    <div
                      className="w-full rounded-t bg-gradient-to-t from-indigo-500 to-violet-400"
                      style={{
                        height: `${Math.max((d.answered / maxAnswered) * 100, d.answered > 0 ? 3 : 0)}%`,
                      }}
                    />
                  </div>
                ))}
              </div>
            )}
            <p className="mt-3 text-[11px] text-white/40">
              {data.activity_by_day[0]?.date} →{" "}
              {data.activity_by_day[data.activity_by_day.length - 1]?.date} (UTC)
            </p>
          </div>

          <div className="glass-card rounded-2xl p-6">
            <h2 className="text-sm font-bold text-white">Most-practiced sections</h2>
            {data.top_sections.length === 0 ? (
              <p className="mt-3 text-sm text-white/50">No section activity yet.</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {data.top_sections.map((s) => (
                  <li key={s.section} className="flex items-center gap-3">
                    <span className="w-24 shrink-0 text-xs font-semibold capitalize text-white/80">
                      {s.section}
                    </span>
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-2.5 rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-400"
                        style={{ width: `${(s.attempts / maxSection) * 100}%` }}
                      />
                    </div>
                    <span className="w-28 shrink-0 text-right text-xs tabular-nums text-white/60">
                      {s.attempts} att · {s.accuracy_pct}%
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
