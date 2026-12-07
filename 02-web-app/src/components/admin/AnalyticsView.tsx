"use client";

import { useCallback, useEffect, useState } from "react";
import { Info, RefreshCw } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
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
        { label: "Registered students", value: data.registered_students },
        { label: `New sign-ups (${data.window_days}d)`, value: data.new_registrations },
        { label: `Active students (${data.window_days}d)`, value: data.active_students },
        { label: `Questions answered (${data.window_days}d)`, value: data.questions_answered },
        { label: "Accuracy", value: `${data.accuracy_pct}%` },
        { label: `Mock exams started (${data.window_days}d)`, value: data.mock_started },
        { label: `Mock exams completed (${data.window_days}d)`, value: data.mock_completed },
        { label: "Completion rate", value: `${data.completion_rate}%` },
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
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                days === r
                  ? "bg-[#647FA8] text-white"
                  : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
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
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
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
      <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          Metrics cover <strong>registered students</strong> only. <strong>Active</strong>{" "}
          = answered ≥1 question in the period. Guest usage is not tracked yet (no event
          instrumentation), so no guest numbers are shown rather than estimated.
        </span>
      </div>

      {loading && !data ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          ))}
        </div>
      ) : data ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {cards.map((c) => (
              <div
                key={c.label}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <p className="text-2xl font-bold text-[#26364B] tabular-nums">{c.value}</p>
                <p className="mt-1 text-xs font-medium text-slate-500">{c.label}</p>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-bold text-[#26364B]">
              Questions answered per day
            </h2>
            {data.questions_answered === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                No study activity recorded in this period.
              </p>
            ) : (
              <div className="mt-4 flex h-40 items-end gap-0.5">
                {data.activity_by_day.map((d) => (
                  <div
                    key={d.date}
                    className="flex flex-1 flex-col items-center justify-end"
                    title={`${d.date}: ${d.answered} answered, ${d.correct} correct`}
                  >
                    <div
                      className="w-full rounded-t bg-[#647FA8]"
                      style={{
                        height: `${Math.max((d.answered / maxAnswered) * 100, d.answered > 0 ? 3 : 0)}%`,
                      }}
                    />
                  </div>
                ))}
              </div>
            )}
            <p className="mt-2 text-[11px] text-slate-400">
              {data.activity_by_day[0]?.date} → {data.activity_by_day[data.activity_by_day.length - 1]?.date} (UTC)
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-bold text-[#26364B]">Most-practiced sections</h2>
            {data.top_sections.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">No section activity yet.</p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {data.top_sections.map((s) => (
                  <li key={s.section} className="flex items-center gap-3">
                    <span className="w-24 shrink-0 text-xs font-semibold capitalize text-slate-700">
                      {s.section}
                    </span>
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-2.5 rounded-full bg-[#897BB5]"
                        style={{ width: `${(s.attempts / maxSection) * 100}%` }}
                      />
                    </div>
                    <span className="w-28 shrink-0 text-right text-xs tabular-nums text-slate-500">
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
