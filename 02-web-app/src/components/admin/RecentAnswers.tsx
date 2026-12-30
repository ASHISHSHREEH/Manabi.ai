"use client";

import { ErrorNote } from "@/components/admin/AdminList";
import { StudentAnswerItem } from "@/components/admin/StudentAnswers";
import { useAdminData } from "@/components/admin/useAdminData";
import type { AdminStudentAnswer } from "@/components/admin/types";

/** Who answered what most recently, across all students. */
export function RecentAnswers({
  token,
  refreshKey,
  onViewStudent,
}: {
  token: string;
  refreshKey: string;
  onViewStudent: (userId: string) => void;
}) {
  const { data, error, reload } = useAdminData<AdminStudentAnswer[]>(
    "/api/v1/admin/recent-answers?limit=8",
    token,
    refreshKey,
  );
  return (
    <section className="admin-card rounded-2xl p-6">
      <h2 className="text-sm font-bold text-nav">Latest answers</h2>
      <p className="mt-1 text-xs text-slate-500">
        Up to 3 per student. Click a question to see what they chose.
      </p>
      {error && <ErrorNote message={error} onRetry={reload} />}
      {!data && !error && <div className="mt-4 h-32 animate-pulse rounded-xl bg-slate-100" />}
      {data?.length === 0 && (
        <p className="mt-3 text-sm text-slate-500">Nobody has answered a question yet.</p>
      )}
      {data && data.length > 0 && (
        <ul className="mt-2 divide-y divide-slate-100">
          {data.map((a) => (
            <StudentAnswerItem
              key={`${a.student_id}:${a.question_id}`}
              answer={a}
              onViewStudent={onViewStudent}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
