"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { formatAgo, wrongChoiceNote } from "@/lib/studentAnswers";
import { ErrorNote, GroupTabs, Pager } from "@/components/admin/AdminList";
import { AnswerItem } from "@/components/admin/AnswerItem";
import { useAdminData } from "@/components/admin/useAdminData";
import type {
  AdminStudentAnswer,
  AdminStudentAnswerPage,
  AnswerGroup,
} from "@/components/admin/types";

const PREVIEW = 5;
const PAGE = 20;
const GROUPS: { key: AnswerGroup; label: string }[] = [
  { key: "all", label: "All questions" },
  { key: "still_wrong", label: "Still wrong" },
  { key: "wrong", label: "Wrong at least once" },
  { key: "blank", label: "Left empty" },
];

interface StudentAnswersProps {
  token: string;
  studentId: string;
  studentName: string;
  refreshKey: unknown;
}

/** The student's newest answers beside their mistakes; each opens in full over the screen. */
export function StudentAnswers(props: StudentAnswersProps) {
  const [openGroup, setOpenGroup] = useState<AnswerGroup | null>(null);
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <AnswerBox
        {...props}
        title="Latest answers"
        hint="Practice and mocks, newest first. Click a question to see the choices."
        // Questions left empty in a mock are not answers, and one mock could fill the box.
        group="answered"
        openGroup="all"
        empty="No questions answered yet."
        buttonLabel={(n) => `Show all ${n} questions`}
        onShowAll={setOpenGroup}
      />
      <AnswerBox
        {...props}
        title="Mistakes"
        hint="Wrong the last time they tried, newest first."
        group="still_wrong"
        openGroup="still_wrong"
        empty="No mistakes to fix right now."
        buttonLabel={(n) => `Show all ${n} mistakes`}
        onShowAll={setOpenGroup}
      />
      {openGroup && (
        <AllAnswersDialog {...props} startGroup={openGroup} onClose={() => setOpenGroup(null)} />
      )}
    </div>
  );
}

/** The newest few of one group, and a button when there are more to see. */
function AnswerBox({
  token,
  studentId,
  refreshKey,
  title,
  hint,
  group,
  openGroup,
  empty,
  buttonLabel,
  onShowAll,
}: StudentAnswersProps & {
  title: string;
  hint: string;
  group: AnswerGroup;
  /** The filter that is on when the full list opens. */
  openGroup: AnswerGroup;
  empty: string;
  buttonLabel: (total: number) => string;
  onShowAll: (group: AnswerGroup) => void;
}) {
  const { data, error, reload } = useAdminData<AdminStudentAnswerPage>(
    `/api/v1/admin/users/${studentId}/answers?group=${group}&limit=${PREVIEW}&offset=0`,
    token,
    refreshKey,
  );
  const total = data?.counts[openGroup] ?? 0;
  return (
    <section className="admin-card min-w-0 rounded-2xl p-6">
      <h2 className="text-sm font-bold text-nav">{title}</h2>
      <p className="mt-1 text-xs text-slate-500">{hint}</p>
      {error && <ErrorNote message={error} onRetry={reload} />}
      {!data && !error && <div className="mt-4 h-48 animate-pulse rounded-xl bg-slate-100" />}
      {data &&
        (data.answers.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">{empty}</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100">
            {data.answers.map((a) => (
              <StudentAnswerItem key={a.question_id} answer={a} />
            ))}
          </ul>
        ))}
      {data && total > data.answers.length && (
        <button
          type="button"
          onClick={() => onShowAll(openGroup)}
          className="mt-3 w-full cursor-pointer rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-brand hover:bg-slate-50"
        >
          {buttonLabel(total)}
        </button>
      )}
    </section>
  );
}

/** Every question the student answered, over the whole screen, with filters and pages. */
function AllAnswersDialog({
  token,
  studentId,
  studentName,
  refreshKey,
  startGroup,
  onClose,
}: StudentAnswersProps & { startGroup: AnswerGroup; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [group, setGroup] = useState<AnswerGroup>(startGroup);
  const [offset, setOffset] = useState(0);
  const { data, error, loading, reload } = useAdminData<AdminStudentAnswerPage>(
    `/api/v1/admin/users/${studentId}/answers?group=${group}&limit=${PAGE}&offset=${offset}`,
    token,
    refreshKey,
  );

  // showModal() keeps the keyboard inside, closes on Escape and gives focus back to the button.
  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = before;
      el?.close();
    };
  }, []);

  useEffect(() => {
    if (data && data.offset > 0 && data.offset >= data.total) setOffset(0);
  }, [data]);

  // A new page or filter starts from its first question.
  useEffect(() => {
    list.current?.scrollTo(0, 0);
  }, [data?.offset, group]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="all-answers-title"
      onClose={onClose}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-white p-0 text-slate-900"
    >
      <div className="mx-auto flex h-full max-w-4xl flex-col">
        <header className="border-b border-slate-200 px-4 py-4 sm:px-6">
          <div className="flex items-start justify-between gap-3">
            <h2 id="all-answers-title" className="min-w-0 break-words text-base font-bold text-nav">
              What {studentName} answered
            </h2>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <X className="h-4 w-4" aria-hidden="true" /> Close
            </button>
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
        </header>
        <div ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6 sm:px-6">
          {error && <ErrorNote message={error} onRetry={reload} />}
          {!data && !error && <div className="mt-4 h-48 animate-pulse rounded-xl bg-slate-100" />}
          {data && (
            <div className={loading ? "opacity-60" : ""} aria-busy={loading}>
              {data.answers.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">Nothing here.</p>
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
        </div>
      </div>
    </dialog>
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
