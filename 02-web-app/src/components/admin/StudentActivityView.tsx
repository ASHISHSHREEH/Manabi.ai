"use client";

import { Fragment, useEffect, useState } from "react";
import { ArrowLeft, Award, CheckCircle2, ClipboardList, RefreshCw } from "lucide-react";
import { ErrorNote } from "@/components/admin/AdminList";
import { StatsCard } from "@/components/admin/StatsCard";
import { StudentAnswers } from "@/components/admin/StudentAnswers";
import { StudentList } from "@/components/admin/StudentList";
import { StudentMockResult } from "@/components/admin/StudentMockResult";
import { StudyProgress } from "@/components/admin/StudyProgress";
import { useAdminData } from "@/components/admin/useAdminData";
import type { StudentActivity, StudentGroup } from "@/components/admin/types";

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

/** The student list, or one student when `studentId` is set. */
export function StudentActivityView({
  token,
  studentId,
  initialGroup,
  onSelect,
}: {
  token: string;
  studentId: string | null;
  initialGroup: StudentGroup;
  onSelect: (studentId: string | null) => void;
}) {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [studentId]);

  return (
    <>
      <StudentList
        token={token}
        initialGroup={initialGroup}
        hidden={studentId !== null}
        onViewStudent={onSelect}
      />
      {studentId && (
        <StudentDetail
          key={studentId}
          token={token}
          studentId={studentId}
          onBack={() => onSelect(null)}
        />
      )}
    </>
  );
}

function StudentDetail({
  token,
  studentId,
  onBack,
}: {
  token: string;
  studentId: string;
  onBack: () => void;
}) {
  const [days, setDays] = useState<number>(30);
  const [openMock, setOpenMock] = useState<string | null>(null);
  const { data, error, loading, reload } = useAdminData<StudentActivity>(
    `/api/v1/admin/users/${studentId}/activity?days=${days}`,
    token,
  );

  const cards = data
    ? [
        {
          title: `Answered (${data.window_days}d)`,
          value: data.total_answered,
          badge: data.total_blank > 0 ? `${data.total_blank} more left empty in mocks` : "Study volume",
          icon: ClipboardList,
        },
        {
          title: `Correct (${data.window_days}d)`,
          value: data.total_correct,
          badge: "Right answers",
          icon: CheckCircle2,
        },
        {
          title: "Accuracy",
          value: `${data.accuracy_pct}%`,
          badge: "Success rate",
          icon: Award,
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-brand hover:underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All students
      </button>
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
              onClick={reload}
              disabled={loading}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>

          {error && <ErrorNote message={error} onRetry={reload} />}

          {loading && !data ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="admin-card h-32 animate-pulse rounded-2xl" />
              ))}
            </div>
          ) : data ? (
            <>
              {/* Identity header */}
              <div className="admin-card rounded-2xl p-6">
                <h2 className="text-base font-bold text-nav">{data.display_name}</h2>
                <p className="mt-0.5 text-sm text-slate-500">{data.email}</p>
                <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-500">
                  <span>
                    Role:{" "}
                    <span className="font-semibold capitalize text-slate-800">{data.role}</span>
                  </span>
                  <span>
                    Joined:{" "}
                    <span className="font-semibold text-slate-800">
                      {formatWhen(data.created_at)}
                    </span>
                  </span>
                  <span>
                    Last login:{" "}
                    <span className="font-semibold text-slate-800">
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
                  />
                ))}
              </div>

              {/* Recent mock attempts */}
              <div className="admin-card rounded-2xl p-6">
                <h2 className="text-sm font-bold text-nav">Recent mock attempts</h2>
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
                          <th className="px-4 py-2.5" aria-label="Answers" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.recent_mocks.map((m) => (
                          <Fragment key={m.id}>
                          <tr
                            className="hover:bg-slate-50/70"
                          >
                            <td className="px-4 py-2.5 font-semibold text-nav">{m.exam_code}</td>
                            <td className="px-4 py-2.5 capitalize text-slate-700">{m.mode}</td>
                            <td className="px-4 py-2.5 text-slate-600">
                              {m.status.replace(/_/g, " ")}
                            </td>
                            <td className="px-4 py-2.5 text-slate-500">
                              {formatWhen(m.started_at)}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">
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
                                    m.passed ? "text-emerald-700" : "text-rose-600"
                                  }`}
                                >
                                  {m.passed ? "passed" : "failed"}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              {m.scaled_score !== null && (
                                <button
                                  type="button"
                                  aria-expanded={openMock === m.id}
                                  onClick={() => setOpenMock(openMock === m.id ? null : m.id)}
                                  className="cursor-pointer text-xs font-semibold text-brand hover:underline"
                                >
                                  {openMock === m.id ? "Hide answers" : "See answers"}
                                </button>
                              )}
                            </td>
                          </tr>
                          {openMock === m.id && (
                            <tr>
                              <td colSpan={7} className="px-4 py-3">
                                <StudentMockResult
                                  token={token}
                                  studentId={studentId}
                                  attemptId={m.id}
                                />
                              </td>
                            </tr>
                          )}
                          </Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Per-section accuracy */}
              <div className="admin-card rounded-2xl p-6">
                <h2 className="text-sm font-bold text-nav">Accuracy by section</h2>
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
                            <td className="px-4 py-2.5 font-semibold text-nav">{s.exam_code}</td>
                            <td className="px-4 py-2.5 capitalize text-slate-700">{s.section}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                              {s.attempts}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                              {s.correct}
                            </td>
                            <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-emerald-700">
                              {s.accuracy_pct}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <StudyProgress data={data} />

              <StudentAnswers
                key={studentId}
                token={token}
                studentId={studentId}
                studentName={data.display_name}
                refreshKey={data.generated_at}
              />
            </>
          ) : null}
    </div>
  );
}
