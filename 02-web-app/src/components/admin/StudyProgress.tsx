"use client";

import { Empty, Panel } from "@/components/admin/AnalyticsParts";
import { OutcomeChart } from "@/components/admin/OutcomeChart";
import type { StudentActivity } from "@/components/admin/types";
import {
  chartPoints,
  MIN_ANSWERS_TO_COMPARE,
  shortDate,
  studyTrend,
} from "@/lib/adminAnalytics";

/** Does this student study regularly, and are they getting better? */
export function StudyProgress({ data }: { data: StudentActivity }) {
  const days = data.activity_by_day.map((d) => ({
    date: d.date,
    right: d.correct,
    wrong: d.answered - d.correct,
  }));
  const trend = studyTrend(days, data.created_at);
  const change = trend.halves && trend.halves.now - trend.halves.before;

  return (
    <Panel
      title="Study days and progress"
      hint={`Each bar is one ${days.length > 31 ? "week" : "day"}. A taller bar means more questions.`}
    >
      {trend.daysStudied === 0 ? (
        <Empty>No questions answered in the last {data.window_days} days.</Empty>
      ) : (
        <>
          <dl className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Fact
              label="Days studied"
              value={`${trend.daysStudied} of ${trend.daysPossible}`}
              note={trend.joinedInPeriod ? "Counted since they joined" : `Last ${data.window_days} days`}
            />
            <Fact
              label="Last studied"
              value={trend.lastStudied ? shortDate(trend.lastStudied) : "–"}
              note="The student's own date"
            />
            <Fact
              label="Getting better?"
              value={
                change === null
                  ? "Too early to say"
                  : change === 0
                    ? "No change"
                    : `${change > 0 ? "Up" : "Down"} ${Math.abs(change)} points`
              }
              note={
                trend.halves
                  ? `${trend.halves.now}% right in the last ${trend.halves.days} days, ${trend.halves.before}% before that`
                  : `Needs ${MIN_ANSWERS_TO_COMPARE} answers in each half of this period`
              }
            />
          </dl>
          <OutcomeChart points={chartPoints(days)} withBlank={false} />
        </>
      )}
    </Panel>
  );
}

function Fact({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-xl bg-slate-50 px-4 py-3">
      <dt className="text-xs font-semibold text-slate-500">{label}</dt>
      <dd className="mt-1 text-lg font-bold text-slate-900 tabular-nums">{value}</dd>
      <dd className="mt-0.5 text-xs text-slate-600">{note}</dd>
    </div>
  );
}
