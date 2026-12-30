"use client";

import { ArrowRight } from "lucide-react";
import { ErrorNote } from "@/components/admin/AdminList";
import { StudentTable } from "@/components/admin/StudentTable";
import { useAdminData } from "@/components/admin/useAdminData";
import type { AdminStudentPage } from "@/components/admin/types";

const SHOWN = 5;

interface StudentRosterProps {
  token: string;
  /** Changes when the Overview is refreshed, so the list reloads with it. */
  refreshKey: string;
  onViewStudent: (userId: string) => void;
  onShowAll: () => void;
}

/** The first few students on the Overview, quiet ones first, and the way to all of them. */
export function StudentRoster({ token, refreshKey, onViewStudent, onShowAll }: StudentRosterProps) {
  const { data, error, reload } = useAdminData<AdminStudentPage>(
    `/api/v1/admin/students?limit=${SHOWN}`,
    token,
    refreshKey,
  );

  return (
    <section className="admin-card rounded-2xl p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold text-nav">Your students</h2>
        {data && data.total > 0 && (
          <p className="text-xs text-slate-500">
            {data.counts.quiet === 0
              ? "Everyone studied in the last 3 days"
              : `${data.counts.quiet} of ${data.total} have not studied for 3 days or more. They come first.`}
          </p>
        )}
      </div>

      {error && <ErrorNote message={error} onRetry={reload} />}
      {!data && !error && <div className="mt-4 h-32 animate-pulse rounded-xl bg-slate-100" />}
      {data?.total === 0 && <p className="mt-3 text-sm text-slate-500">No students yet.</p>}
      {data && data.total > 0 && (
        <>
          <StudentTable rows={data.students} onViewStudent={onViewStudent} />
          <button
            type="button"
            onClick={onShowAll}
            className="mt-4 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-brand hover:bg-slate-50"
          >
            {data.total > SHOWN ? `Show all ${data.total} students` : "Open the student list"}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </>
      )}
    </section>
  );
}
