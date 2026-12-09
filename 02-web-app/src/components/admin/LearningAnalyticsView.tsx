"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Award, GraduationCap, Info, RefreshCw, Target } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import { StatsCard } from "@/components/admin/StatsCard";
import type { AdminLearningAnalytics } from "@/components/admin/types";

interface LearningAnalyticsViewProps {
  token: string;
}

const RANGES = [7, 30, 90] as const;

function accuracyTone(pct: number): string {
  if (pct >= 75) return "text-emerald-700";
  if (pct >= 50) return "text-amber-700";
  return "text-rose-700";
}

export function LearningAnalyticsView({ token }: LearningAnalyticsViewProps) {
  const [data, setData] = useState<AdminLearningAnalytics | null>(null);
  const [days, setDays] = useState<number>(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const load = useCallback(
    async (window: number) => {
      setLoading(true);
      setError("");
      try {
        const d = await adminRequest<AdminLearningAnalytics>(
          `/api/v1/admin/learning-analytics?days=${window}`,
          token,
        );
        setData(d);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load learning analytics.");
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
          title: "Study accuracy",
          value: `${data.overall_accuracy_pct}%`,
          badge: `${data.total_correct}/${data.total_answered} answered`,
          icon: Target,
        },
        {
          title: "Mock pass rate",
          value: `${data.overall_pass_rate_pct}%`,
          badge: `${data.mock_passed}/${data.mock_completed} passed`,
          icon: Award,
        },
        {
          title: `Questions (${data.window_days}d)`,
          value: data.total_answered,
          badge: "Study answers",
          icon: GraduationCap,
        },
        {
          title: "Mocks completed",
          value: data.mock_completed,
          badge: `${data.window_days}d window`,
          icon: GraduationCap,
        },
      ]
    : [];

  const maxSectionAttempts = data
    ? Math.max(1, ...data.section_mastery.map((s) => s.attempts))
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

      <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
        <span>
          Cross-student <strong>learning outcomes</strong> from real data — no individual&apos;s
          answers are shown. Hardest questions rank by accuracy among questions seen at least{" "}
          {data?.min_attempts_for_hardest ?? 5} times across all students.
        </span>
      </div>

      {loading && !data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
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
            <h2 className="text-sm font-bold text-nav">Accuracy per day</h2>
            {data.total_answered === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                No study activity recorded in this period.
              </p>
            ) : (
              <div className="mt-4 h-56 w-full min-w-0">
                {mounted ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={data.accuracy_by_day}
                      margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis
                        dataKey="date"
                        tickLine={false}
                        axisLine={false}
                        tick={{ fontSize: 11, fill: "#64748b" }}
                      />
                      <YAxis
                        domain={[0, 100]}
                        tickLine={false}
                        axisLine={false}
                        tick={{ fontSize: 12, fill: "#64748b" }}
                        unit="%"
                      />
                      <Tooltip
                        cursor={{ stroke: "#e2e8f0" }}
                        contentStyle={{
                          borderRadius: "12px",
                          border: "1px solid #e2e8f0",
                          backgroundColor: "#ffffff",
                          color: "#0f172a",
                          fontSize: "12px",
                        }}
                        formatter={(v) => [`${v}%`, "Accuracy"]}
                      />
                      <Line
                        type="monotone"
                        dataKey="accuracy_pct"
                        name="Accuracy"
                        stroke="#4f46e5"
                        strokeWidth={2}
                        dot={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full w-full rounded-xl bg-slate-50" />
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="admin-card rounded-2xl p-6">
              <h2 className="text-sm font-bold text-nav">Mastery by section</h2>
              {data.section_mastery.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">No section data yet.</p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {data.section_mastery.map((s) => (
                    <li key={s.section} className="flex items-center gap-3">
                      <span className="w-24 shrink-0 text-xs font-semibold capitalize text-slate-700">
                        {s.section}
                      </span>
                      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-2.5 rounded-full bg-nav"
                          style={{ width: `${(s.attempts / maxSectionAttempts) * 100}%` }}
                        />
                      </div>
                      <span
                        className={`w-28 shrink-0 text-right text-xs font-semibold tabular-nums ${accuracyTone(s.accuracy_pct)}`}
                      >
                        {s.accuracy_pct}% · {s.attempts} att
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="admin-card rounded-2xl p-6">
              <h2 className="text-sm font-bold text-nav">Mock pass rate by exam</h2>
              {data.pass_rate_by_exam.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">
                  No completed mock exams in this period.
                </p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {data.pass_rate_by_exam.map((m) => (
                    <li key={m.exam_code} className="flex items-center gap-3">
                      <span className="w-16 shrink-0 text-xs font-semibold text-slate-700">
                        {m.exam_code}
                      </span>
                      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-2.5 rounded-full bg-brand"
                          style={{ width: `${m.pass_rate_pct}%` }}
                        />
                      </div>
                      <span className="w-28 shrink-0 text-right text-xs font-semibold tabular-nums text-slate-600">
                        {m.pass_rate_pct}% · {m.passed}/{m.completed}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="admin-card rounded-2xl p-6">
            <h2 className="text-sm font-bold text-nav">Hardest questions</h2>
            {data.hardest_questions.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                Not enough answers yet to rank question difficulty.
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Prompt</th>
                      <th className="px-4 py-2.5 font-semibold">Exam</th>
                      <th className="px-4 py-2.5 font-semibold">Section</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Seen</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Accuracy</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.hardest_questions.map((q) => (
                      <tr key={q.question_id} className="hover:bg-slate-50/70">
                        <td className="max-w-[280px] px-4 py-2.5">
                          <p className="truncate text-nav" title={q.prompt}>
                            {q.prompt}
                          </p>
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">{q.exam_code}</td>
                        <td className="px-4 py-2.5 capitalize text-slate-700">{q.section}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                          {q.seen}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-semibold tabular-nums ${accuracyTone(q.accuracy_pct)}`}
                        >
                          {q.accuracy_pct}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
