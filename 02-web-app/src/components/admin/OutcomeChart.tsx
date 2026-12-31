"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AXIS_TICK, OUTCOMES, TooltipBox, useMounted } from "@/components/admin/AnalyticsParts";
import { shortDate, type ChartPoint } from "@/lib/adminAnalytics";

/** Right and wrong answers per day or week, stacked: the height is how much was studied. */
export function OutcomeChart({
  points,
  withBlank = true,
}: {
  points: ChartPoint[];
  /** False where the server sends no empty mock questions per day. */
  withBlank?: boolean;
}) {
  const mounted = useMounted();
  const outcomes = OUTCOMES.filter((o) => withBlank || o.key !== "blank");
  return (
    <>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium text-slate-600">
        {outcomes.map((o) => (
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
                      {p.accuracy !== null && <p>{p.accuracy}% right</p>}
                    </TooltipBox>
                  );
                }}
              />
              {outcomes.map((o) => (
                <Bar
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
  );
}
