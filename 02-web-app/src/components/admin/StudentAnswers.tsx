"use client";

import { useEffect, useState } from "react";
import { formatAgo, wrongChoiceNote } from "@/lib/studentAnswers";
import { ErrorNote, GroupTabs, Pager } from "@/components/admin/AdminList";
import { AnswerItem } from "@/components/admin/AnswerItem";
import { useAdminData } from "@/components/admin/useAdminData";
import type {
  AdminStudentAnswer,
  AdminStudentAnswerPage,
  AnswerGroup,
} from "@/components/admin/types";

const PAGE = 20;
const GROUPS: { key: AnswerGroup; label: string }[] = [
  { key: "all", label: "All questions" },
  { key: "still_wrong", label: "Still wrong" },
  { key: "wrong", label: "Wrong at least once" },
  { key: "blank", label: "Left empty" },
];

/** Every question one student answered, and what they got wrong. */
export function StudentAnswers({
  token,
  studentId,
  refreshKey,
}: {
  token: string;
  studentId: string;
  refreshKey: unknown;
}) {
  const [group, setGroup] = useState<AnswerGroup>("all");
  const [offset, setOffset] = useState(0);
  const { data, error, loading, reload } = useAdminData<AdminStudentAnswerPage>(
    `/api/v1/admin/users/${studentId}/answers?group=${group}&limit=${PAGE}&offset=${offset}`,
    token,
    refreshKey,
  );

  useEffect(() => {
    if (data && data.offset > 0 && data.offset >= data.total) setOffset(0);
  }, [data]);

  return (
    <section className="admin-card rounded-2xl p-6">
      <h2 className="text-sm font-bold text-nav">What they answered</h2>
      <p className="mt-1 text-xs text-slate-500">
        Practice and mocks together, newest first. Click a question to see the choices.
      </p>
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
      {!data && !error && <div className="mt-4 h-48 animate-pulse rounded-xl bg-slate-100" />}
      {data && (
        <div className={loading ? "opacity-60" : ""} aria-busy={loading}>
          {data.answers.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              {data.counts.all === 0 ? "No questions answered yet." : "Nothing here."}
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-100">
              {data.answers.map((a) => (
                <StudentAnswerItem key={a.question_id} answer={a} />
              ))}
            </ul>
          )}
          <Pager offset={offset} limit={PAGE} total={data.total} onChange={setOffset} />
        </div>
      )}
    </section>
  );
}

/** One answer row; the Overview also shows whose it is and opens them. */
export function StudentAnswerItem({
  answer: a,
  onViewStudent,
}: {
  answer: AdminStudentAnswer;
  onViewStudent?: (userId: string) => void;
}) {
  const leftEmpty = !a.last_correct && a.wrong_choice === "blank";
  return (
    <AnswerItem
      question={a}
      result={leftEmpty ? "empty" : a.last_correct ? "right" : "wrong"}
      pickedId={a.wrong_option_id}
      note={wrongChoiceNote(a.wrong_choice, a.last_correct)}
      footer={
        onViewStudent && (
          <button
            type="button"
            onClick={() => onViewStudent(a.student_id)}
            className="cursor-pointer text-sm font-semibold text-brand hover:underline"
          >
            See everything {a.student_name} answered
          </button>
        )
      }
      meta={
        <>
          {onViewStudent && <strong className="text-slate-800">{a.student_name} · </strong>}
          {formatAgo(a.last_answered_at)} · {leftEmpty ? "left empty in a mock" : `right ${a.times_correct} of ${a.times_seen}`}
        </>
      }
    />
  );
}
