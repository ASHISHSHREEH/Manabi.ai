"use client";

import { formatAgo } from "@/lib/studentAnswers";
import type { AdminStudentRow, StudentMockAttemptItem } from "@/components/admin/types";

function describeMock(mock: StudentMockAttemptItem | null): string {
  if (!mock) return "None yet";
  if (mock.scaled_score === null || mock.max_score === null) {
    return `${mock.exam_code} · not finished`;
  }
  return `${mock.exam_code} · ${mock.scaled_score}/${mock.max_score} · ${mock.passed ? "passed" : "failed"}`;
}

/** One row per student. The whole row opens the student. */
export function StudentTable({
  rows,
  onViewStudent,
}: {
  rows: AdminStudentRow[];
  onViewStudent: (userId: string) => void;
}) {
  return (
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
            <tr
              key={r.id}
              onClick={() => onViewStudent(r.id)}
              className="cursor-pointer hover:bg-slate-50/70"
            >
              <td className="px-4 py-2.5">
                {/* The button keeps the row usable from the keyboard; its click reaches the row. */}
                <button
                  type="button"
                  title={`Open ${r.display_name}`}
                  className="cursor-pointer text-left font-semibold text-brand hover:underline"
                >
                  {r.display_name}
                </button>
                {!r.is_active && (
                  <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    Deactivated
                  </span>
                )}
                <p className="text-xs text-slate-500">
                  {r.level ?? "No level yet"} · {r.email}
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
                {r.weakest_accuracy_pct === 100 ? (
                  "No weak section"
                ) : r.weakest_section ? (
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
  );
}
