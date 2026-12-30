"use client";

import { useState } from "react";
import { ErrorNote, GroupTabs } from "@/components/admin/AdminList";
import { AnswerItem } from "@/components/admin/AnswerItem";
import { useAdminData } from "@/components/admin/useAdminData";
import type { MockAttemptResult } from "@/types/question";

type MockGroup = "wrong" | "all";
const GROUPS: { key: MockGroup; label: string }[] = [
  { key: "wrong", label: "Wrong" },
  { key: "all", label: "All" },
];

/** One finished mock: section scores and each answer the student gave. */
export function StudentMockResult({
  token,
  studentId,
  attemptId,
}: {
  token: string;
  studentId: string;
  attemptId: string;
}) {
  const [group, setGroup] = useState<MockGroup>("wrong");
  const { data, error, reload } = useAdminData<MockAttemptResult>(
    `/api/v1/admin/users/${studentId}/mocks/${attemptId}`,
    token,
  );
  if (error) return <ErrorNote message={error} onRetry={reload} />;
  if (!data) return <div className="h-32 animate-pulse rounded-xl bg-slate-100" />;

  const wrong = data.questions.filter((q) => !q.is_correct);
  const shown = group === "wrong" ? wrong : data.questions;
  return (
    <div>
      <ul className="flex flex-wrap gap-2">
        {data.section_scores.map((s) => (
          <li key={s.section} className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
            {s.label}{" "}
            <strong className="tabular-nums text-slate-900">
              {s.correct}/{s.total}
            </strong>
          </li>
        ))}
      </ul>
      <div className="mt-3">
        <GroupTabs
          groups={GROUPS}
          counts={{ wrong: wrong.length, all: data.questions.length }}
          active={group}
          onChange={setGroup}
        />
      </div>
      {shown.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">Every answer was right.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100">
          {shown.map((q) => (
            <AnswerItem
              key={q.question_id}
              question={q}
              correct={q.is_correct}
              pickedId={q.selected_option_id}
              note={q.selected_option_id ? undefined : "No choice is saved for this question. The student most likely left it empty."}
              meta={`Question ${q.index + 1}`}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
