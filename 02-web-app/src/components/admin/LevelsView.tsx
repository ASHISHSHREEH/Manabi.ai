"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Clock, Info, RefreshCw } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import type { ExamCatalogItem } from "@/components/admin/types";

interface LevelsViewProps {
  token: string;
}

function formatDuration(sec: number): string {
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h}h ${rem}m` : `${h}h`;
}

export function LevelsView({ token }: LevelsViewProps) {
  const [levels, setLevels] = useState<ExamCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      // Reuses the public exam catalogue; an admin's bearer passes platform_gate even under
      // maintenance mode, so this always resolves for an admin.
      const rows = await adminRequest<ExamCatalogItem[]>("/api/v1/exams", token);
      setLevels(rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load levels.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs text-slate-500">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
          <span>
            Read-only view of each exam blueprint — section quotas, timing, and pass rules —
            with how many questions are currently live in the bank. Blueprints are defined in
            the backend; edit the bank in <strong>Question Bank</strong>.
          </span>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>

      {error && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
          {error}
        </p>
      )}

      {loading && levels.length === 0 ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="admin-card h-48 animate-pulse rounded-2xl" />
          ))}
        </div>
      ) : (
        levels.map((lvl) => {
          const shortfall = lvl.sections.filter(
            (s) => s.available_count < s.target_count,
          ).length;
          return (
            <div key={lvl.code} className="admin-card rounded-2xl p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-nav px-2 py-0.5 text-xs font-bold text-white">
                      {lvl.code}
                    </span>
                    <h2 className="text-base font-bold text-nav">{lvl.name}</h2>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{lvl.pass_rule_summary}</p>
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    {formatDuration(lvl.duration_sec)}
                  </span>
                  <span>
                    Pass <strong className="text-slate-800">{lvl.pass_total}</strong> /{" "}
                    {lvl.max_score}
                  </span>
                  <span className="capitalize">{lvl.scoring_model} scoring</span>
                </div>
              </div>

              {shortfall > 0 && (
                <p className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  {shortfall} section{shortfall === 1 ? "" : "s"} below target question count
                </p>
              )}

              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Section</th>
                      <th className="px-4 py-2.5 text-right font-semibold">In bank</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Target</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Time</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Scaled</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {lvl.sections.map((s) => {
                      const short = s.available_count < s.target_count;
                      return (
                        <tr key={s.section} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5">
                            <span className="font-semibold text-nav">{s.label}</span>{" "}
                            <span className="text-xs capitalize text-slate-400">
                              {s.section}
                            </span>
                          </td>
                          <td
                            className={`px-4 py-2.5 text-right font-semibold tabular-nums ${
                              short ? "text-amber-700" : "text-emerald-700"
                            }`}
                          >
                            {s.available_count}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                            {s.target_count}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                            {formatDuration(s.duration_sec)}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-slate-500">
                            {s.min_scaled_score !== null && s.max_scaled_score !== null
                              ? `${s.min_scaled_score}–${s.max_scaled_score}`
                              : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
