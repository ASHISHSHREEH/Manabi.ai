"use client";

import { useEffect, useState } from "react";
import { adminRequest } from "@/components/admin/adminApi";
import type { AdminStudentRow, StudentMockAttemptItem } from "@/components/admin/types";

interface StudentRosterProps {
  token: string;
  /** Changes when the Overview is refreshed, so the list reloads with it. */
  refreshKey: string;
  onViewStudent: (userId: string) => void;
}

function formatAgo(iso: string): string {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function describeMock(mock: StudentMockAttemptItem | null): string {
  if (!mock) return "None yet";
  if (mock.scaled_score === null || mock.max_score === null) {
    return `${mock.exam_code} · not finished`;
  }
  return `${mock.exam_code} · ${mock.scaled_score}/${mock.max_score} · ${mock.passed ? "passed" : "failed"}`;
}

/** Who is studying and who has gone quiet. Quiet students come first (the server sorts). */
export function StudentRoster({ token, refreshKey, onViewStudent }: StudentRosterProps) {
  const [rows, setRows] = useState<AdminStudentRow[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    adminRequest<AdminStudentRow[]>("/api/v1/admin/student-roster", token)
      .then((data) => {
        if (!current) return;
        setRows(data);
        setError("");
      })
      .catch((e) => {
        if (current) setError(e instanceof Error ? e.message : "Could not load the students.");
      });
    return () => {
      current = false;
    };
  }, [token, refreshKey]);

  const quiet = rows?.filter((r) => r.is_quiet).length ?? 0;

  return (
    <section className="admin-card rounded-2xl p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold text-nav">Your students</h2>
        {rows && rows.length > 0 && (
          <p className="text-xs text-slate-500">
            {quiet === 0
              ? "Everyone studied in the last 3 days"
              : `${quiet} of ${rows.length} have not studied for 3 days or more`}
          </p>
        )}
      </div>

      {error && (
        <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
          {error}
        </p>
      )}
      {!rows && !error && <div className="mt-4 h-32 animate-pulse rounded-xl bg-slate-100" />}
      {rows?.length === 0 && <p className="mt-3 text-sm text-slate-500">No students yet.</p>}

      {rows && rows.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Student</th>
                <th className="px-4 py-2.5 font-semibold">Last studied</th>
                <th className="px-4 py-2.5 font-semibold">Last 7 days</th>
                <th className="px-4 py-2.5 font-semibold">Weakest section</th>
                <th className="px-4 py-2.5 font-semibold">Last mock</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => onViewStudent(r.id)}
                      title={`Open ${r.display_name}'s activity`}
                      className="cursor-pointer text-left font-semibold text-brand hover:underline"
                    >
                      {r.display_name}
                    </button>
                    <p className="text-xs text-slate-500">
                      {r.target_exam ?? "No level chosen"} · {r.email}
                    </p>
                  </td>
                  <td
                    className={`px-4 py-2.5 ${r.is_quiet ? "font-semibold text-rose-700" : "text-slate-700"}`}
                  >
                    {r.last_studied_at
                      ? formatAgo(r.last_studied_at)
                      : `Never (joined ${formatAgo(r.created_at)})`}
                  </td>
                  <td className="px-4 py-2.5 tabular-nums text-slate-700">
                    {r.answered_7d === 0
                      ? "0 answers"
                      : `${r.answered_7d} answers · ${r.accuracy_7d}% right`}
                  </td>
                  <td className="px-4 py-2.5 text-slate-700">
                    {r.weakest_section ? (
                      <>
                        <span className="capitalize">{r.weakest_section}</span> ·{" "}
                        <span className="tabular-nums">{r.weakest_accuracy_pct}%</span>
                      </>
                    ) : (
                      "Not enough answers"
                    )}
                  </td>
                  <td className="px-4 py-2.5 tabular-nums text-slate-700">
                    {describeMock(r.last_mock)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
