"use client";

import { useState } from "react";
import {
  Bar as ChartBar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AnalyticsToolbar,
  AXIS_TICK,
  Bar,
  Empty,
  LoadingCards,
  NumberCard,
  OUTCOMES,
  Panel,
  TooltipBox,
  useAnalytics,
  useMounted,
} from "@/components/admin/AnalyticsParts";
import type { AdminAnalytics } from "@/components/admin/types";
import {
  chartPoints,
  comparedWithBefore,
  percent,
  plural,
  shortDate,
  type ChartPoint,
} from "@/lib/adminAnalytics";

const CONTENT_ROWS = 8;

/** Is anyone using the site, how often, and which content. */
export function AnalyticsView({ token }: { token: string }) {
  const page = useAnalytics<AdminAnalytics>("/api/v1/admin/analytics", token, (d) =>
    Array.isArray(d.content_use),
  );
  const { data } = page;
  return (
    <div className="space-y-6">
      <AnalyticsToolbar {...page} />
      {data ? <Usage data={data} /> : page.loading && <LoadingCards />}
    </div>
  );
}

function Usage({ data }: { data: AdminAnalytics }) {
  const mounted = useMounted();
  const [allContent, setAllContent] = useState(false);
  const days = data.window_days;
  const points = chartPoints(data.activity_by_day);
  const used = data.content_use.filter((c) => c.students > 0);
  const unused = data.content_use.filter((c) => c.students === 0);
  const mostStudents = Math.max(1, ...data.study_habits.map((h) => h.students));
  const stillOpen = data.mocks_by_exam.reduce((n, m) => n + m.still_open, 0);

  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <NumberCard
          title="Students who studied"
          value={`${data.active_students} of ${data.registered_students}`}
          note={comparedWithBefore(data.active_students, data.previous_active_students, days)}
        />
        <NumberCard
          title="Questions"
          value={data.questions_answered.toLocaleString("en")}
          note={
            data.questions_blank > 0
              ? `${data.questions_blank.toLocaleString("en")} of them left blank in mocks`
              : comparedWithBefore(data.questions_answered, data.previous_questions_answered, days)
          }
        />
        <NumberCard
          title="Mocks finished"
          value={`${data.mock_completed} of ${data.mock_started}`}
          note={
            data.mock_started === 0
              ? "No mock was started"
              : stillOpen > 0
                ? `${stillOpen} still open`
                : `${percent(data.completion_rate)} of the mocks started`
          }
        />
        <NumberCard
          title="New sign-ups"
          value={String(data.new_registrations)}
          note={
            data.never_studied > 0
              ? `${plural(data.never_studied, "student")} in total never answered a question`
              : "Every student has answered at least one question"
          }
        />
      </div>

      <Panel
        title={days > 31 ? "Questions per week" : "Questions per day"}
        hint="Practice and finished mocks together."
      >
        {data.questions_answered === 0 ? (
          <Empty>Nobody studied in the last {days} days.</Empty>
        ) : (
          <>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium text-slate-600">
              {OUTCOMES.map((o) => (
                <li key={o.key} className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-sm"
                    style={{ backgroundColor: o.color }}
                    aria-hidden="true"
                  />
                  {o.label}
                </li>
              ))}
            </ul>
            <div className="mt-3 h-56 w-full min-w-0">
              {mounted && (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={points} margin={{ top: 8, right: 4, left: -16, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="#e2e8f0" />
                    <XAxis
                      dataKey="date"
                      tickFormatter={shortDate}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={16}
                      tick={AXIS_TICK}
                    />
                    <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={AXIS_TICK} />
                    <Tooltip
                      cursor={{ fill: "#f1f5f9" }}
                      content={({ active, payload }) => {
                        const p = payload?.[0]?.payload as ChartPoint | undefined;
                        if (!active || !p) return null;
                        return (
                          <TooltipBox point={p}>
                            <p>{p.right} right</p>
                            <p>{p.wrong} wrong</p>
                            {p.blank > 0 && <p>{p.blank} left blank</p>}
                          </TooltipBox>
                        );
                      }}
                    />
                    {OUTCOMES.map((o) => (
                      <ChartBar
                        key={o.key}
                        dataKey={o.key}
                        stackId="questions"
                        fill={o.color}
                        stroke="#ffffff"
                        strokeWidth={1}
                        maxBarSize={28}
                        isAnimationActive={false}
                      />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </>
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="How often students study" hint={`Days with study in the last ${days} days.`}>
          {data.registered_students === 0 ? (
            <Empty>No students yet.</Empty>
          ) : (
            <ul className="space-y-3">
              {data.study_habits.map((h, i) => (
                <li key={h.label} className="flex items-center gap-3 text-xs">
                  <span className="w-28 shrink-0 font-semibold text-slate-700">{h.label}</span>
                  <Bar
                    share={h.students / mostStudents}
                    className={i === 0 ? "bg-slate-400" : "bg-brand"}
                  />
                  <span className="w-20 shrink-0 text-right tabular-nums text-slate-600">
                    {plural(h.students, "student")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="What happened to mocks"
          hint="Not finished means the student left and can no longer go back to it."
        >
          {data.mocks_by_exam.length === 0 ? (
            <Empty>No mock was started in the last {days} days.</Empty>
          ) : (
            <table className="w-full text-left text-xs tabular-nums text-slate-700">
              <thead className="text-slate-500">
                <tr>
                  <th className="pb-2 font-semibold">Level</th>
                  <th className="pb-2 text-right font-semibold">Started</th>
                  <th className="pb-2 text-right font-semibold">Finished</th>
                  <th className="pb-2 text-right font-semibold">Open now</th>
                  <th className="pb-2 text-right font-semibold">Not finished</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.mocks_by_exam.map((m) => (
                  <tr key={m.exam_code}>
                    <td className="py-2 font-semibold">{m.exam_code}</td>
                    <td className="py-2 text-right">{m.started}</td>
                    <td className="py-2 text-right">{m.finished}</td>
                    <td className="py-2 text-right">{m.still_open}</td>
                    <td
                      className={`py-2 text-right ${m.given_up > 0 ? "font-semibold text-rose-700" : ""}`}
                    >
                      {m.given_up}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>

      <Panel
        title="What students practise"
        hint="The bar shows how much of each section's question bank has been tried."
      >
        {used.length === 0 ? (
          <Empty>No question was answered in the last {days} days.</Empty>
        ) : (
          <>
            <ul className="space-y-3">
              {(allContent ? used : used.slice(0, CONTENT_ROWS)).map((c) => (
                <li
                  key={`${c.exam_code} ${c.section}`}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"
                >
                  <span className="w-28 shrink-0 font-semibold text-slate-700">
                    {c.exam_code} {c.section}
                  </span>
                  <Bar share={c.questions_tried / c.questions} />
                  <span className="w-full text-slate-600 tabular-nums sm:w-60 sm:text-right">
                    {plural(c.students, "student")} · {c.questions_tried} of {c.questions} questions
                  </span>
                </li>
              ))}
            </ul>
            {used.length > CONTENT_ROWS && (
              <button
                type="button"
                onClick={() => setAllContent(!allContent)}
                className="mt-4 cursor-pointer text-xs font-semibold text-brand hover:underline"
              >
                {allContent ? "Show fewer" : `Show all ${used.length}`}
              </button>
            )}
            {unused.length > 0 && (
              <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
                Nobody practised: {unused.map((c) => `${c.exam_code} ${c.section}`).join(", ")}.
              </p>
            )}
          </>
        )}
      </Panel>

      <p className="text-xs text-slate-500">
        Only students with an account are counted. Guests are not saved on the server.
      </p>
    </>
  );
}
