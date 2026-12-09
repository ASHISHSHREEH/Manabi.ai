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
import { Award, CheckCircle2, ClipboardList, Info, RefreshCw, Search } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import { StatsCard } from "@/components/admin/StatsCard";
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
        {
          title: `Answered (${data.window_days}d)`,
          value: data.total_answered,
          badge: "Study volume",
          icon: ClipboardList,
          gradient: "from-indigo-500 to-violet-500",
        },
        {
          title: `Correct (${data.window_days}d)`,
          value: data.total_correct,
          badge: "Right answers",
          icon: CheckCircle2,
          gradient: "from-emerald-500 to-teal-500",
        },
        {
          title: "Accuracy",
          value: `${data.accuracy_pct}%`,
          badge: "Success rate",
          icon: Award,
          gradient: "from-amber-500 to-orange-500",
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      {/* Student picker */}
      <div className="glass-card rounded-2xl p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search a student by email or name"
            className="w-full rounded-xl border border-white/15 bg-white/5 py-2 pl-9 pr-3 text-sm text-white placeholder-white/40 focus:border-indigo-400 focus:outline-none"
          />
        </div>
        <div className="mt-3 max-h-56 overflow-y-auto rounded-xl border border-white/10 bg-black/20">
          {filtered.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-white/40">
              {users.length === 0 ? "No accounts yet." : "No accounts match your search."}
            </p>
          ) : (
            <ul className="divide-y divide-white/10">
              {filtered.map((u) => (
                <li key={u.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(u.id)}
                    className={`flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-left text-sm transition-colors ${
                      selectedId === u.id
                        ? "bg-indigo-500/20 text-white"
                        : "text-white/80 hover:bg-white/[0.05]"
                    }`}
                  >
                    <span className="min-w-0 truncate font-medium">{u.email}</span>
                    <span className="shrink-0 text-xs text-white/45">{u.display_name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {!selectedId ? (
        <div className="glass-card flex items-start gap-2.5 rounded-2xl p-5 text-sm text-white/60">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400" aria-hidden="true" />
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
              onClick={() => selectedId && load(selectedId, days)}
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

          {loading && !data ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="glass-card h-32 animate-pulse rounded-2xl" />
              ))}
            </div>
          ) : data ? (
            <>
              {/* Identity header */}
              <div className="glass-card rounded-2xl p-6">
                <h2 className="text-base font-bold text-white">{data.display_name}</h2>
                <p className="mt-0.5 text-sm text-white/60">{data.email}</p>
                <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-white/50">
                  <span>
                    Role:{" "}
                    <span className="font-semibold capitalize text-white/85">{data.role}</span>
                  </span>
                  <span>
                    Joined:{" "}
                    <span className="font-semibold text-white/85">
                      {formatWhen(data.created_at)}
                    </span>
                  </span>
                  <span>
                    Last login:{" "}
                    <span className="font-semibold text-white/85">
                      {formatWhen(data.last_login_at)}
                    </span>
                  </span>
                </div>
              </div>

              {/* Summary cards */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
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

              {/* Per-day activity chart */}
              <div className="glass-card rounded-2xl p-6">
                <h2 className="text-sm font-bold text-white">Questions answered per day</h2>
                {data.total_answered === 0 ? (
                  <p className="mt-3 text-sm text-white/50">
                    No study activity recorded in this period.
                  </p>
                ) : (
                  <>
                    <div className="mt-3 flex items-center gap-4 text-xs font-medium text-white/70">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-sm bg-indigo-400" aria-hidden="true" />
                        Answered
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" aria-hidden="true" />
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
                            <CartesianGrid
                              strokeDasharray="3 3"
                              vertical={false}
                              stroke="rgba(255,255,255,0.08)"
                            />
                            <XAxis
                              dataKey="date"
                              tickLine={false}
                              axisLine={false}
                              tick={{ fontSize: 11, fill: "rgba(255,255,255,0.5)" }}
                            />
                            <YAxis
                              allowDecimals={false}
                              tickLine={false}
                              axisLine={false}
                              tick={{ fontSize: 12, fill: "rgba(255,255,255,0.5)" }}
                            />
                            <Tooltip
                              cursor={{ fill: "rgba(255,255,255,0.05)" }}
                              contentStyle={{
                                borderRadius: "12px",
                                border: "1px solid rgba(255,255,255,0.12)",
                                backgroundColor: "#0f172a",
                                color: "#f8fafc",
                                fontSize: "12px",
                              }}
                            />
                            <Bar
                              dataKey="answered"
                              name="Answered"
                              fill="#818cf8"
                              radius={[6, 6, 0, 0]}
                              maxBarSize={36}
                            />
                            <Bar
                              dataKey="correct"
                              name="Correct"
                              fill="#34d399"
                              radius={[6, 6, 0, 0]}
                              maxBarSize={36}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      ) : (
                        <div className="h-full w-full rounded-xl bg-white/5" />
                      )}
                    </div>
                    <p className="mt-2 text-[11px] text-white/40">
                      {data.activity_by_day[0]?.date} →{" "}
                      {data.activity_by_day[data.activity_by_day.length - 1]?.date} (UTC)
                    </p>
                  </>
                )}
              </div>

              {/* Per-section accuracy */}
              <div className="glass-card rounded-2xl p-6">
                <h2 className="text-sm font-bold text-white">Accuracy by section</h2>
                {data.sections.length === 0 ? (
                  <p className="mt-3 text-sm text-white/50">No section activity yet.</p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[480px] text-left text-sm">
                      <thead className="border-b border-white/10 bg-white/[0.03] text-xs uppercase tracking-wide text-white/50">
                        <tr>
                          <th className="px-4 py-2.5 font-semibold">Exam</th>
                          <th className="px-4 py-2.5 font-semibold">Section</th>
                          <th className="px-4 py-2.5 text-right font-semibold">Attempts</th>
                          <th className="px-4 py-2.5 text-right font-semibold">Correct</th>
                          <th className="px-4 py-2.5 text-right font-semibold">Accuracy</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/10">
                        {data.sections.map((s) => (
                          <tr key={`${s.exam_code}-${s.section}`} className="hover:bg-white/[0.03]">
                            <td className="px-4 py-2.5 font-medium text-white">{s.exam_code}</td>
                            <td className="px-4 py-2.5 capitalize text-white/70">{s.section}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-white/70">
                              {s.attempts}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-white/70">
                              {s.correct}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-emerald-400">
                              {s.accuracy_pct}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Recent mock attempts */}
              <div className="glass-card rounded-2xl p-6">
                <h2 className="text-sm font-bold text-white">Recent mock attempts</h2>
                {data.recent_mocks.length === 0 ? (
                  <p className="mt-3 text-sm text-white/50">No mock exam attempts yet.</p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[640px] text-left text-sm">
                      <thead className="border-b border-white/10 bg-white/[0.03] text-xs uppercase tracking-wide text-white/50">
                        <tr>
                          <th className="px-4 py-2.5 font-semibold">Exam</th>
                          <th className="px-4 py-2.5 font-semibold">Mode</th>
                          <th className="px-4 py-2.5 font-semibold">Status</th>
                          <th className="px-4 py-2.5 font-semibold">Started</th>
                          <th className="px-4 py-2.5 text-right font-semibold">Score</th>
                          <th className="px-4 py-2.5 text-right font-semibold">Result</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/10">
                        {data.recent_mocks.map((m, i) => (
                          <tr
                            key={`${m.exam_code}-${m.started_at}-${i}`}
                            className="hover:bg-white/[0.03]"
                          >
                            <td className="px-4 py-2.5 font-medium text-white">{m.exam_code}</td>
                            <td className="px-4 py-2.5 capitalize text-white/70">{m.mode}</td>
                            <td className="px-4 py-2.5 text-white/70">
                              {m.status.replace(/_/g, " ")}
                            </td>
                            <td className="px-4 py-2.5 text-white/50">
                              {formatWhen(m.started_at)}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-white/70">
                              {m.scaled_score !== null && m.max_score !== null
                                ? `${m.scaled_score} / ${m.max_score}`
                                : "—"}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              {m.passed === null ? (
                                <span className="text-xs text-white/40">—</span>
                              ) : (
                                <span
                                  className={`text-xs font-semibold ${
                                    m.passed ? "text-emerald-400" : "text-rose-400"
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
