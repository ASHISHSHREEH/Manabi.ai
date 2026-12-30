"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { ErrorNote, GroupTabs, Pager } from "@/components/admin/AdminList";
import { StudentTable } from "@/components/admin/StudentTable";
import { useAdminData } from "@/components/admin/useAdminData";
import type { AdminStudentPage, StudentGroup } from "@/components/admin/types";

const PAGE = 25;
const GROUPS: { key: StudentGroup; label: string }[] = [
  { key: "all", label: "All" },
  { key: "active_now", label: "Active now" },
  { key: "studied_today", label: "Studied in 24 hours" },
  { key: "quiet", label: "Quiet 3+ days" },
];

/** Every student, a page at a time. The server searches, so it stays quick with thousands. */
export function StudentList({
  token,
  initialGroup,
  hidden,
  onViewStudent,
}: {
  token: string;
  initialGroup: StudentGroup;
  /** True while one student is open: the list keeps its page and search but loads nothing. */
  hidden: boolean;
  onViewStudent: (userId: string) => void;
}) {
  const [group, setGroup] = useState(initialGroup);
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    const next = typed.trim();
    if (next === query) return;
    const timer = setTimeout(() => {
      setQuery(next);
      setOffset(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [typed, query]);

  const params = new URLSearchParams({
    group,
    q: query,
    limit: String(PAGE),
    offset: String(offset),
  });
  const { data, error, loading, reload } = useAdminData<AdminStudentPage>(
    hidden ? null : `/api/v1/admin/students?${params}`,
    token,
  );

  // The list can get shorter while someone is on its last page.
  useEffect(() => {
    if (data && data.offset > 0 && data.offset >= data.total) setOffset(0);
  }, [data]);

  if (hidden) return null;
  return (
    <section className="admin-card rounded-2xl p-6">
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
          aria-hidden="true"
        />
        <input
          type="search"
          value={typed}
          maxLength={120}
          onChange={(e) => setTyped(e.target.value)}
          aria-label="Search students"
          placeholder="Search a student by name or email"
          className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder-slate-400 focus:border-brand focus:bg-white focus:outline-none"
        />
      </div>
      <div className="mt-3">
        <GroupTabs
          groups={GROUPS}
          counts={data?.counts}
          active={group}
          onChange={(g) => {
            setGroup(g);
            setOffset(0);
          }}
        />
      </div>

      {error && <ErrorNote message={error} onRetry={reload} />}
      {!data && !error && <div className="mt-4 h-64 animate-pulse rounded-xl bg-slate-100" />}
      {data && (
        <div className={loading ? "opacity-60" : ""} aria-busy={loading}>
          {data.students.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">
              {query
                ? "No student matches this search."
                : group === "all"
                  ? "No students yet."
                  : "No students in this group right now."}
            </p>
          ) : (
            <StudentTable rows={data.students} onViewStudent={onViewStudent} />
          )}
          <Pager offset={offset} limit={PAGE} total={data.total} onChange={setOffset} />
        </div>
      )}
    </section>
  );
}
