"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Info, RefreshCw, Search } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import type { AdminUser, StudentActivity } from "@/components/admin/types";

interface StudentActivityViewProps {
  token: string;
  users: AdminUser[];
}

const RANGES = [7, 30, 90] as const;

function formatWhen(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function StudentActivityView({ token, users }: StudentActivityViewProps) {
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [data, setData] = useState<StudentActivity | null>(null);
  const [days, setDays] = useState<number>(30);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = q
      ? users.filter(
          (u) =>
            u.email.toLowerCase().includes(q) ||
            u.display_name.toLowerCase().includes(q),
        )
      : users;
    return rows.slice(0, 50);
  }, [users, query]);

  const load = useCallback(
    async (id: string, window: number) => {
      setLoading(true);
      setError("");
      try {
        const d = await adminRequest<StudentActivity>(
          `/api/v1/admin/users/${id}/activity?days=${window}`,
          token,
        );
        setData(d);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load activity.");
        setData(null);
      } finally {
        setLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    if (selectedId) load(selectedId, days);
  }, [selectedId, days, load]);

  const cards = data
    ? [
        { label: `Questions answered (${data.window_days}d)`, value: data.total_answered },
        { label: `Correct (${data.window_days}d)`, value: data.total_correct },
        { label: "Accuracy", value: `${data.accuracy_pct}%` },
      ]
    : [];

  return (
    <div className="space-y-6">
      {/* Student picker */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search a student by email or name"
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-800 placeholder-slate-400 focus:border-[#647FA8] focus:outline-none"
          />
        </div>
        <div className="mt-3 max-h-56 overflow-y-auto rounded-xl border border-slate-100">
          {filtered.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-slate-400">
              {users.length === 0 ? "No accounts yet." : "No accounts match your search."}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {filtered.map((u) => (
                <li key={u.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(u.id)}
                    className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm transition-colors ${
                      selectedId === u.id
                        ? "bg-[#647FA8]/10 text-[#26364B]"
                        : "hover:bg-slate-50 text-slate-700"
                    }`}
                  >
                    <span className="min-w-0 truncate font-medium">{u.email}</span>
                    <span className="shrink-0 text-xs text-slate-400">{u.display_name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {!selectedId ? (
        <div className="flex items-start gap-2 rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-500 shadow-sm">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
          <span>Select a student above to view their activity.</span>
        </div>
      ) : (
        <>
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
              onClick={() => selectedId && load(selectedId, days)}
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

          {loading && !data ? (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white" />
              ))}
            </div>
          ) : data ? (
            <>
              {/* Identity header */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="text-base font-bold text-[#26364B]">{data.display_name}</h2>
                <p className="mt-0.5 text-sm text-slate-500">{data.email}</p>
                <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-500">
                  <span>
                    Role: <span className="font-semibold capitalize text-slate-700">{data.role}</span>
                  </span>
                  <span>
                    Joined: <span className="font-semibold text-slate-700">{formatWhen(data.created_at)}</span>
                  </span>
                  <span>
                    Last login: <span className="font-semibold text-slate-700">{formatWhen(data.last_login_at)}</span>
                  </span>
                </div>
              </div>

              {/* Summary cards */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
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

              {/* Per-day activity chart */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="text-sm font-bold text-[#26364B]">Questions answered per day</h2>
                {data.total_answered === 0 ? (
                  <p className="mt-3 text-sm text-slate-500">
                    No study activity recorded in this period.
                  </p>
                ) : (
                  <>
                    <div className="mt-3 flex items-center gap-4 text-xs font-medium text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-sm bg-[#647FA8]" aria-hidden="true" />
                        Answered
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-sm bg-[#10b981]" aria-hidden="true" />
                        Correct
                      </span>
                    </div>
                    <div className="mt-4 h-56 w-full min-w-0">
                      {mounted ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={data.activity_by_day}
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
                              allowDecimals={false}
                              tickLine={false}
                              axisLine={false}
                              tick={{ fontSize: 12, fill: "#64748b" }}
                            />
                            <Tooltip
                              cursor={{ fill: "#f1f5f9" }}
                              contentStyle={{
                                borderRadius: "12px",
                                border: "1px solid #e2e8f0",
                                fontSize: "12px",
                              }}
                            />
                            <Bar
                              dataKey="answered"
                              name="Answered"
                              fill="#647FA8"
                              radius={[6, 6, 0, 0]}
                              maxBarSize={36}
                            />
                            <Bar
                              dataKey="correct"
                              name="Correct"
                              fill="#10b981"
                              radius={[6, 6, 0, 0]}
                              maxBarSize={36}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      ) : (
                        <div className="h-full w-full rounded-xl bg-slate-50" />
                      )}
                    </div>
                    <p className="mt-2 text-[11px] text-slate-400">
                      {data.activity_by_day[0]?.date} →{" "}
                      {data.activity_by_day[data.activity_by_day.length - 1]?.date} (UTC)
                    </p>
                  </>
                )}
              </div>

              {/* Per-section accuracy */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="text-sm font-bold text-[#26364B]">Accuracy by section</h2>
                {data.sections.length === 0 ? (
                  <p className="mt-3 text-sm text-slate-500">No section activity yet.</p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[480px] text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5 font-semibold">Exam</th>
                          <th className="px-4 py-2.5 font-semibold">Section</th>
                          <th className="px-4 py-2.5 text-right font-semibold">Attempts</th>
                          <th className="px-4 py-2.5 text-right font-semibold">Correct</th>
                          <th className="px-4 py-2.5 text-right font-semibold">Accuracy</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.sections.map((s) => (
                          <tr key={`${s.exam_code}-${s.section}`} className="hover:bg-slate-50/70">
                            <td className="px-4 py-2.5 font-medium text-[#26364B]">{s.exam_code}</td>
                            <td className="px-4 py-2.5 capitalize text-slate-600">{s.section}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">{s.attempts}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">{s.correct}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">{s.accuracy_pct}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Recent mock attempts */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="text-sm font-bold text-[#26364B]">Recent mock attempts</h2>
                {data.recent_mocks.length === 0 ? (
                  <p className="mt-3 text-sm text-slate-500">No mock exam attempts yet.</p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[640px] text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5 font-semibold">Exam</th>
                          <th className="px-4 py-2.5 font-semibold">Mode</th>
                          <th className="px-4 py-2.5 font-semibold">Status</th>
                          <th className="px-4 py-2.5 font-semibold">Started</th>
                          <th className="px-4 py-2.5 text-right font-semibold">Score</th>
                          <th className="px-4 py-2.5 text-right font-semibold">Result</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.recent_mocks.map((m, i) => (
                          <tr key={`${m.exam_code}-${m.started_at}-${i}`} className="hover:bg-slate-50/70">
                            <td className="px-4 py-2.5 font-medium text-[#26364B]">{m.exam_code}</td>
                            <td className="px-4 py-2.5 capitalize text-slate-600">{m.mode}</td>
                            <td className="px-4 py-2.5 text-slate-600">{m.status.replace(/_/g, " ")}</td>
                            <td className="px-4 py-2.5 text-slate-500">{formatWhen(m.started_at)}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                              {m.scaled_score !== null && m.max_score !== null
                                ? `${m.scaled_score} / ${m.max_score}`
                                : "—"}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              {m.passed === null ? (
                                <span className="text-xs text-slate-400">—</span>
                              ) : (
                                <span
                                  className={`text-xs font-semibold ${
                                    m.passed ? "text-emerald-600" : "text-rose-500"
                                  }`}
                                >
                                  {m.passed ? "passed" : "failed"}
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
        </>
      )}
    </div>
  );
}
