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
        },
        {
          title: `New sign-ups (${data.window_days}d)`,
          value: data.new_registrations,
          badge: "Window growth",
          icon: UserPlus,
        },
        {
          title: `Active students (${data.window_days}d)`,
          value: data.active_students,
          badge: "Answered ≥1 Q",
          icon: Activity,
        },
        {
          title: `Questions (${data.window_days}d)`,
          value: data.questions_answered,
          badge: `${data.questions_correct} correct`,
          icon: CheckCircle2,
        },
        {
          title: "Accuracy",
          value: `${data.accuracy_pct}%`,
          badge: "Registered study",
          icon: Award,
        },
        {
          title: `Mocks started (${data.window_days}d)`,
          value: data.mock_started,
          badge: "Timed sessions",
          icon: ClipboardList,
        },
        {
          title: `Mocks completed (${data.window_days}d)`,
          value: data.mock_completed,
          badge: `${data.completion_rate}% completion`,
          icon: ClipboardCheck,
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
              className={`cursor-pointer rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                days === r
                  ? "bg-brand text-white"
                  : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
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
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {error && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
          {error}
        </p>
      )}

      {/* Honest measurement note — guests persist nothing server-side. */}
      <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
        <span>
          Metrics cover <strong>registered students</strong> only. <strong>Active</strong>{" "}
          = answered ≥1 question in the period. Guest usage is not tracked server-side, so
          no guest numbers are estimated.
        </span>
      </div>

      {loading && !data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="admin-card h-32 animate-pulse rounded-2xl" />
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
              />
            ))}
          </div>

          <div className="admin-card rounded-2xl p-6">
            <h2 className="text-sm font-bold text-nav">Questions answered per day</h2>
            {data.questions_answered === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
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
                      className="w-full rounded-t bg-nav"
                      style={{
                        height: `${Math.max((d.answered / maxAnswered) * 100, d.answered > 0 ? 3 : 0)}%`,
                      }}
                    />
                  </div>
                ))}
              </div>
            )}
            <p className="mt-3 text-[11px] text-slate-400">
              {data.activity_by_day[0]?.date} →{" "}
              {data.activity_by_day[data.activity_by_day.length - 1]?.date} (UTC)
            </p>
          </div>

          <div className="admin-card rounded-2xl p-6">
            <h2 className="text-sm font-bold text-nav">Most-practiced sections</h2>
            {data.top_sections.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">No section activity yet.</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {data.top_sections.map((s) => (
                  <li key={s.section} className="flex items-center gap-3">
                    <span className="w-24 shrink-0 text-xs font-semibold capitalize text-slate-700">
                      {s.section}
                    </span>
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-2.5 rounded-full bg-nav"
                        style={{ width: `${(s.attempts / maxSection) * 100}%` }}
                      />
                    </div>
                    <span className="w-28 shrink-0 text-right text-xs font-medium tabular-nums text-slate-600">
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
