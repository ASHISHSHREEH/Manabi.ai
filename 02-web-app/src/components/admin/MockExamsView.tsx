"use client";

import { useCallback, useEffect, useState } from "react";
import { ClipboardCheck, ClipboardList, Info, RefreshCw } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import { StatsCard } from "@/components/admin/StatsCard";
import type { AdminMockOverview } from "@/components/admin/types";

interface MockExamsViewProps {
  token: string;
  onViewStudent: (userId: string) => void;
}

const RANGES = [7, 30, 90] as const;

function formatWhen(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function MockExamsView({ token, onViewStudent }: MockExamsViewProps) {
  const [data, setData] = useState<AdminMockOverview | null>(null);
  const [days, setDays] = useState<number>(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(
    async (window: number) => {
      setLoading(true);
      setError("");
      try {
        const d = await adminRequest<AdminMockOverview>(
          `/api/v1/admin/mock-exams?days=${window}`,
          token,
        );
        setData(d);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load mock examinations.");
      } finally {
        setLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    load(days);
  }, [load, days]);

  const completionRate =
    data && data.total_attempts > 0
      ? Math.round((data.total_completed / data.total_attempts) * 100)
      : 0;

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

      <div className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 text-xs text-slate-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
        <span>
          Oversight of timed mock examinations. Scores and pass/fail are computed on the
          backend — this view only reports them. Blueprints (sections, pass rules) are in{" "}
          <strong>JLPT / JFT Levels</strong>.
        </span>
      </div>

      {loading && !data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="admin-card h-32 animate-pulse rounded-2xl" />
          ))}
        </div>
      ) : data ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatsCard
              title={`Attempts (${data.window_days}d)`}
              value={data.total_attempts}
              badge="Timed sessions"
              icon={ClipboardList}
            />
            <StatsCard
              title="Completed"
              value={data.total_completed}
              badge={`${completionRate}% completion`}
              icon={ClipboardCheck}
            />
            <StatsCard
              title="Exams attempted"
              value={data.exams.length}
              badge="Distinct levels"
              icon={ClipboardList}
            />
          </div>

          <div className="admin-card rounded-2xl p-6">
            <h2 className="text-sm font-bold text-nav">By exam</h2>
            {data.exams.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                No mock attempts in this period.
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Exam</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Started</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Completed</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Completion</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Pass rate</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Avg score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.exams.map((e) => (
                      <tr key={e.exam_code} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5">
                          <span className="font-semibold text-nav">{e.exam_code}</span>{" "}
                          <span className="text-xs text-slate-400">{e.exam_name}</span>
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                          {e.started}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                          {e.completed}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                          {e.completion_rate}%
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-emerald-700">
                          {e.pass_rate}%
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                          {e.avg_scaled_score !== null ? e.avg_scaled_score : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="admin-card rounded-2xl p-6">
            <h2 className="text-sm font-bold text-nav">Recent attempts</h2>
            {data.recent.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">No recent mock attempts.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Student</th>
                      <th className="px-4 py-2.5 font-semibold">Exam</th>
                      <th className="px-4 py-2.5 font-semibold">Status</th>
                      <th className="px-4 py-2.5 font-semibold">Started</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Score</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Result</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.recent.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5">
                          <button
                            type="button"
                            onClick={() => onViewStudent(r.user_id)}
                            title="See this student"
                            className="block max-w-full cursor-pointer truncate text-left font-medium text-brand hover:underline"
                          >
                            {r.student_email}
                          </button>
                          <p className="text-[11px] text-slate-400">{r.student_name}</p>
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">{r.exam_code}</td>
                        <td className="px-4 py-2.5 capitalize text-slate-600">
                          {r.status.replace(/_/g, " ")}
                        </td>
                        <td className="px-4 py-2.5 text-slate-500">
                          {formatWhen(r.started_at)}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">
                          {r.scaled_score !== null && r.max_score !== null
                            ? `${r.scaled_score} / ${r.max_score}`
                            : "—"}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {r.passed === null ? (
                            <span className="text-xs text-slate-400">—</span>
                          ) : (
                            <span
                              className={`text-xs font-semibold ${
                                r.passed ? "text-emerald-700" : "text-rose-600"
                              }`}
                            >
                              {r.passed ? "passed" : "failed"}
                            </span>
                          )}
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
