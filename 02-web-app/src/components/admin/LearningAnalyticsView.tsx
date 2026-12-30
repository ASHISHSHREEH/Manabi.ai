"use client";

import { useEffect, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Check, ChevronDown, TriangleAlert } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import {
  AnalyticsToolbar,
  AXIS_TICK,
  Bar,
  Empty,
  LoadingCards,
  NumberCard,
  Panel,
  Pill,
  ROWS,
  ShowAll,
  TooltipBox,
  useAnalytics,
  useMounted,
} from "@/components/admin/AnalyticsParts";
import type {
  AdminLearningAnalytics,
  LearningSection,
  MissedQuestion,
  MissedQuestionDetail,
} from "@/components/admin/types";
import { chartPoints, percent, plural, shortDate, type ChartPoint } from "@/lib/adminAnalytics";

const LEVEL_ORDER = ["JFT", "N5", "N4", "N3", "N2", "N1"];
/** Fewer answers than this before is too little to say whether students improved. */
const MIN_TO_COMPARE = 20;

/** What students get wrong, so it can be taught or fixed. */
export function LearningAnalyticsView({ token }: { token: string }) {
  const page = useAnalytics<AdminLearningAnalytics>("/api/v1/admin/learning-analytics", token, (d) =>
    Array.isArray(d.sections),
  );
  const { data } = page;
  return (
    <div className="space-y-6">
      <AnalyticsToolbar {...page} />
      {data ? <Learning data={data} token={token} /> : page.loading && <LoadingCards />}
    </div>
  );
}

function barColor(s: LearningSection): string {
  if (!s.enough_answers) return "bg-slate-300";
  if (s.accuracy_pct < 50) return "bg-rose-600";
  return s.accuracy_pct < 75 ? "bg-amber-500" : "bg-emerald-600";
}

function accuracyNote(data: AdminLearningAnalytics): string {
  const { overall_accuracy_pct: now, previous_accuracy_pct: before, window_days: days } = data;
  if (now === null) return "Nothing answered yet";
  const answered = data.total_answered - data.total_blank;
  if (before === null || data.previous_answered < MIN_TO_COMPARE || answered < MIN_TO_COMPARE) {
    return `${data.total_correct} of ${answered} answers`;
  }
  const change = Math.round((now - before) * 10) / 10;
  if (change === 0) return `Same as the ${days} days before`;
  return `${change > 0 ? "Up" : "Down"} from ${before}% in the ${days} days before`;
}

function Learning({ data, token }: { data: AdminLearningAnalytics; token: string }) {
  const [level, setLevel] = useState("ALL");
  const [allSections, setAllSections] = useState(false);
  const days = data.window_days;
  const levels = LEVEL_ORDER.filter(
    (l) =>
      data.sections.some((s) => s.exam_code === l) || data.mocks_by_exam.some((m) => m.exam_code === l),
  );
  // The chosen level can have no data in a newly chosen period.
  const shown = levels.includes(level) ? level : "ALL";
  const inLevel = (row: { exam_code: string }) => shown === "ALL" || row.exam_code === shown;

  const weakest = data.sections.find((s) => s.enough_answers);
  // One student's mistake says nothing about the question itself.
  const worst = data.missed_questions.find((q) => q.students_missed > 1);
  const sections = data.sections.filter(inLevel);
  const missed = data.missed_questions.filter(inLevel).slice(0, 10);
  const mocks = data.mocks_by_exam.filter(inLevel);

  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <NumberCard
          title="Weakest section"
          value={weakest ? `${weakest.exam_code} ${weakest.section}` : "–"}
          note={
            weakest
              ? `${weakest.accuracy_pct}% right`
              : `Needs ${data.min_answers_for_section} answers in one section`
          }
        />
        <NumberCard
          title="Most missed question"
          value={worst ? worst.question_id : "–"}
          note={
            worst
              ? `${worst.students_missed} of ${plural(worst.students_tried, "student")} got it wrong`
              : "No question was missed by 2 students yet"
          }
        />
        <NumberCard
          title="Right answers"
          value={percent(data.overall_accuracy_pct)}
          note={accuracyNote(data)}
        />
        <NumberCard
          title="Full mocks passed"
          value={`${data.mock_passed} of ${data.mock_completed}`}
          note={
            data.mock_completed === 0
              ? "No full mock was finished"
              : `${percent(data.overall_pass_rate_pct)} passed`
          }
        />
      </div>

      <AccuracyChart data={data} />

      {levels.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Level">
          {["ALL", ...levels].map((l) => (
            <Pill key={l} active={shown === l} onClick={() => setLevel(l)}>
              {l === "ALL" ? "All levels" : l}
            </Pill>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel
          title="Sections, weakest first"
          hint="Each student's latest answer to each question. Blank mock questions are left out."
        >
          {sections.length === 0 ? (
            <Empty>No answers in the last {days} days.</Empty>
          ) : (
            <ul className="space-y-3">
              {(allSections ? sections : sections.slice(0, ROWS)).map((s) => (
                <li key={`${s.exam_code} ${s.section}`} className="flex items-center gap-3 text-xs">
                  <span className="w-28 shrink-0 font-semibold text-slate-700">
                    {s.exam_code} {s.section}
                  </span>
                  <Bar share={s.right / s.answers} className={barColor(s)} />
                  <span className="w-28 shrink-0 text-right tabular-nums text-slate-600">
                    {s.enough_answers ? (
                      <>
                        <strong className="text-slate-900">{s.accuracy_pct}%</strong> of {s.answers}
                      </>
                    ) : (
                      `Only ${plural(s.answers, "answer")}`
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <ShowAll total={sections.length} open={allSections} onToggle={setAllSections} />
        </Panel>

        <Panel
          title="Full mock results"
          hint={
            data.section_mocks > 0
              ? `${plural(data.section_mocks, "single-section mock")} not counted here.`
              : undefined
          }
        >
          {mocks.length === 0 ? (
            <Empty>No full mock was finished in the last {days} days.</Empty>
          ) : (
            <table className="w-full text-left text-xs tabular-nums text-slate-700">
              <thead className="text-slate-500">
                <tr>
                  <th className="pb-2 font-semibold">Level</th>
                  <th className="pb-2 text-right font-semibold">Passed</th>
                  <th className="pb-2 text-right font-semibold">Average score</th>
                  <th className="pb-2 text-right font-semibold">Left blank</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {mocks.map((m) => (
                  <tr key={m.exam_code}>
                    <td className="py-2 font-semibold">{m.exam_code}</td>
                    <td className="py-2 text-right">
                      {m.passed} of {m.finished}
                    </td>
                    <td className="py-2 text-right">{m.avg_score_pct}%</td>
                    <td className="py-2 text-right">
                      {m.questions > 0 ? `${Math.round((m.blank / m.questions) * 100)}%` : "–"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>

      <Panel
        title="Most missed questions"
        hint="Students whose latest answer was wrong. Open one to see the answers they chose."
      >
        {missed.length === 0 ? (
          <Empty>No missed questions in the last {days} days.</Empty>
        ) : (
          <ul className="divide-y divide-slate-100">
            {missed.map((q) => (
              <MissedRow key={`${q.question_id} ${days}`} question={q} days={days} token={token} />
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}

function AccuracyChart({ data }: { data: AdminLearningAnalytics }) {
  const mounted = useMounted();
  const points = chartPoints(data.accuracy_by_day);
  return (
    <Panel
      title={data.window_days > 31 ? "Right answers per week" : "Right answers per day"}
      hint="All levels together. Days without study have no dot."
    >
      {data.overall_accuracy_pct === null ? (
        <Empty>No answers in the last {data.window_days} days.</Empty>
      ) : (
        <div className="h-48 w-full min-w-0">
          {mounted && (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={points} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#e2e8f0" />
                <XAxis
                  dataKey="date"
                  tickFormatter={shortDate}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={16}
                  tick={AXIS_TICK}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 25, 50, 75, 100]}
                  unit="%"
                  tickLine={false}
                  axisLine={false}
                  tick={AXIS_TICK}
                />
                <Tooltip
                  cursor={{ stroke: "#cbd5e1" }}
                  content={({ active, payload }) => {
                    const p = payload?.[0]?.payload as ChartPoint | undefined;
                    if (!active || !p || p.accuracy === null) return null;
                    return (
                      <TooltipBox point={p}>
                        <p>
                          {p.accuracy}% right ({p.right} of {p.right + p.wrong})
                        </p>
                      </TooltipBox>
                    );
                  }}
                />
                <Line
                  dataKey="accuracy"
                  stroke="#4f46e5"
                  strokeWidth={2}
                  dot={{ r: 4, fill: "#4f46e5", stroke: "#ffffff", strokeWidth: 2 }}
                  connectNulls
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      )}
    </Panel>
  );
}

function MissedRow({
  question,
  days,
  token,
}: {
  question: MissedQuestion;
  days: number;
  token: string;
}) {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<MissedQuestionDetail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || detail) return;
    let wanted = true;
    setError("");
    adminRequest<MissedQuestionDetail>(
      `/api/v1/admin/learning-analytics/questions/${encodeURIComponent(question.question_id)}?days=${days}`,
      token,
    )
      .then((d) => wanted && setDetail(d))
      .catch((e) => {
        if (wanted) setError(e instanceof Error ? e.message : "Could not load the question.");
      });
    return () => {
      wanted = false;
    };
  }, [open, detail, question.question_id, days, token]);

  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-center gap-3 py-3 text-left hover:bg-slate-50"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-slate-900">{question.prompt}</span>
          <span className="mt-0.5 block text-xs text-slate-500">
            {question.question_id} · {question.exam_code} {question.section}
          </span>
        </span>
        <span className="shrink-0 text-right text-xs tabular-nums text-slate-600">
          <strong className="block text-sm text-slate-900">
            {question.students_missed} of {question.students_tried}
          </strong>
          got it wrong
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div className="pb-4 text-sm">
          {error && <p className="font-medium text-rose-700">{error}</p>}
          {!detail && !error && <div className="h-24 animate-pulse rounded-xl bg-slate-100" />}
          {detail && <QuestionDetail detail={detail} />}
        </div>
      )}
    </li>
  );
}

function QuestionDetail({ detail }: { detail: MissedQuestionDetail }) {
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-4">
      {detail.doubt_key && (
        <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
          <TriangleAlert className="mt-px h-4 w-4 shrink-0" aria-hidden="true" />
          A wrong answer was chosen more often than the right one. Check that the answer key is correct.
        </p>
      )}
      <p className="whitespace-pre-line text-slate-900">{detail.prompt}</p>
      <ul className="space-y-1.5">
        {detail.options.map((o, i) => (
          <li
            key={i}
            className={`flex items-start gap-2 rounded-lg border px-3 py-2 ${
              o.is_correct ? "border-emerald-300 bg-emerald-50" : "border-slate-200"
            }`}
          >
            <span className="min-w-0 flex-1 text-slate-900">{o.text}</span>
            {o.is_correct && (
              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-emerald-800">
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Right answer
              </span>
            )}
            {detail.mock_answers > 0 && (
              <span className="shrink-0 text-xs tabular-nums text-slate-600">
                chosen {o.picks === 1 ? "once" : `${o.picks} times`}
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className="text-xs text-slate-500">
        {detail.mock_answers > 0
          ? "Choices are counted from mocks only. Practice saves right or wrong, not the choice."
          : "It was missed in practice, which saves right or wrong but not the choice."}
        {detail.mock_blank > 0 && ` Left blank ${plural(detail.mock_blank, "time")}.`}
      </p>
      {detail.explanation && (
        <p className="whitespace-pre-line text-xs text-slate-700">{detail.explanation}</p>
      )}
    </div>
  );
}
