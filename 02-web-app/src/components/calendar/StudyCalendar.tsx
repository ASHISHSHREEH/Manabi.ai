"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronDown, Flag, Target, Trash2 } from "lucide-react";
import { Calendar, type CalendarHandle, type ISODateString } from "@astryxdesign/core/Calendar";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import {
  formatReadableDate,
  getActivityTier,
  getMonthSummary,
  parseDateKey,
} from "@/lib/calendar";
import { getLocalDateKey } from "@/lib/storage";
import type { DailyActivityMap } from "@/types/question";

interface StudyCalendarProps {
  dailyActivity: DailyActivityMap;
  dailyTarget: number;
  examDates: Record<string, string>;
  selectedExam?: string;
  onUpdateExamDate?: (exam: string, dateIso: string) => void;
  // Optional collapse control (used on the hub). When onToggle is provided the header
  // becomes a toggle; `open` governs whether the body renders. Defaults to always-open.
  open?: boolean;
  onToggle?: () => void;
}

const ASSIGNABLE_EXAMS = [
  { code: "JFT", label: "JFT-Basic" },
  { code: "N4", label: "N4" },
  { code: "N3", label: "N3" },
  { code: "N2", label: "N2" },
  { code: "N1", label: "N1" },
];

const INITIAL_DATE: ISODateString = "2026-11-25";

function asIsoDate(value: string): ISODateString | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !parseDateKey(value)) return null;
  return value as ISODateString;
}

export function StudyCalendar({
  dailyActivity,
  dailyTarget,
  examDates,
  selectedExam,
  onUpdateExamDate,
  open = true,
  onToggle,
}: StudyCalendarProps) {
  const calendarRef = useRef<CalendarHandle | null>(null);

  // Default SSR cursor cleanly to prevent hydration mismatch, then sync to real client date on mount
  const [todayKey, setTodayKey] = useState<ISODateString>(INITIAL_DATE);
  const [focusDateKey, setFocusDateKey] = useState<ISODateString>(INITIAL_DATE);
  const [selectedDateKey, setSelectedDateKey] = useState<ISODateString>(INITIAL_DATE);

  useEffect(() => {
    const realToday = asIsoDate(getLocalDateKey(new Date()));
    if (!realToday) return;
    setTodayKey(realToday);
    setFocusDateKey(realToday);
    setSelectedDateKey(realToday);
    calendarRef.current?.navigateTo(realToday);
  }, []);

  const focusParsed = useMemo(
    () => parseDateKey(focusDateKey) ?? { year: 2026, monthIndex: 10, day: 25 },
    [focusDateKey]
  );

  const monthSummary = useMemo(
    () =>
      getMonthSummary(
        dailyActivity,
        focusParsed.year,
        focusParsed.monthIndex,
        dailyTarget
      ),
    [dailyActivity, focusParsed.year, focusParsed.monthIndex, dailyTarget]
  );

  // Map YYYY-MM-DD -> array of exam codes scheduled that day
  const examsByDate = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const [examCode, dateIso] of Object.entries(examDates)) {
      if (!dateIso) continue;
      (map[dateIso] ??= []).push(examCode);
    }
    return map;
  }, [examDates]);

  const scheduledExamsList = useMemo(() => {
    return Object.entries(examDates)
      .filter(([, dateIso]) => Boolean(dateIso))
      .sort((a, b) => a[1].localeCompare(b[1]));
  }, [examDates]);

  const activeDaysInMonth = useMemo(() => {
    const prefix = `${focusParsed.year}-${String(focusParsed.monthIndex + 1).padStart(2, "0")}-`;
    return Object.entries(dailyActivity)
      .filter(([dateKey, entry]) => dateKey.startsWith(prefix) && entry.answered > 0)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([dateKey, entry]) => ({
        dateKey,
        day: Number(dateKey.slice(8, 10)),
        answered: entry.answered,
        tier: getActivityTier(entry.answered, dailyTarget),
      }));
  }, [dailyActivity, focusParsed.year, focusParsed.monthIndex, dailyTarget]);

  function jumpToDateKey(dateKey: string) {
    const iso = asIsoDate(dateKey);
    if (!iso) return;
    setSelectedDateKey(iso);
    setFocusDateKey(iso);
    calendarRef.current?.navigateTo(iso);
  }

  const activeCountdownExam =
    selectedExam && selectedExam !== "ALL" && examDates[selectedExam]
      ? selectedExam
      : Object.keys(examDates).find((k) => Boolean(examDates[k]));

  const selectedEntry = dailyActivity[selectedDateKey] ?? { answered: 0, correct: 0 };
  const selectedAcc =
    selectedEntry.answered > 0
      ? Math.round((selectedEntry.correct / selectedEntry.answered) * 100)
      : 0;
  const scheduledOnSelected = examsByDate[selectedDateKey] ?? [];
  const monthAcc =
    monthSummary.totalAnswered > 0
      ? Math.round((monthSummary.totalCorrect / monthSummary.totalAnswered) * 100)
      : 0;

  return (
    <section
      id="calendar"
      aria-labelledby="study-calendar-heading"
      className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 md:p-5"
    >
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className={`flex flex-1 items-start gap-2 text-left ${
            onToggle ? "cursor-pointer" : "cursor-default"
          }`}
        >
          {onToggle && (
            <ChevronDown
              className={`mt-0.5 h-5 w-5 shrink-0 text-slate-400 transition-transform ${
                open ? "" : "-rotate-90"
              }`}
              aria-hidden="true"
            />
          )}
          <span>
            <span className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-indigo-600" aria-hidden="true" />
              <span
                id="study-calendar-heading"
                className="text-[17px] font-semibold text-slate-900 md:text-lg"
              >
                Study &amp; Exam Calendar
              </span>
            </span>
            <span className="mt-0.5 block text-xs text-slate-500">
              {monthSummary.activeDays} active day{monthSummary.activeDays === 1 ? "" : "s"} ·{" "}
              {monthSummary.totalAnswered} Qs answered
              {monthSummary.totalAnswered > 0 ? ` (${monthAcc}% accuracy)` : ""} ·{" "}
              {monthSummary.goalsMet} goal{monthSummary.goalsMet === 1 ? "" : "s"} met
            </span>
          </span>
        </button>

        {open && (
        <div className="flex flex-wrap items-center gap-1.5">
          {activeCountdownExam && examDates[activeCountdownExam] && (
            <button
              type="button"
              onClick={() => jumpToDateKey(examDates[activeCountdownExam])}
              className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              <Flag className="h-3 w-3" aria-hidden="true" />
              {activeCountdownExam} Date
            </button>
          )}

          <button
            type="button"
            onClick={() => jumpToDateKey(todayKey)}
            className="h-9 cursor-pointer rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Today
          </button>
        </div>
        )}
      </div>

      {/* Astryx Calendar + Selected Day Inspector */}
      {open && (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Left 2 cols: Astryx Calendar + Quick Study/Exam Highlights */}
        <div className="flex flex-col gap-3 lg:col-span-2">
          <div className="flex justify-center rounded-xl border border-slate-200 bg-slate-50/50 p-3 md:p-4">
            <Theme theme={neutralTheme} mode="light">
              <Calendar
                handleRef={calendarRef}
                mode="single"
                value={selectedDateKey}
                onChange={(iso) => {
                  setSelectedDateKey(iso);
                  setFocusDateKey(iso);
                }}
                focusDate={focusDateKey}
                onFocusDateChange={(iso) => setFocusDateKey(iso)}
                weekStartsOn="sun"
                hasOutsideDays
                aria-label="Study and exam calendar"
              />
            </Theme>
          </div>

          {(scheduledExamsList.length > 0 || activeDaysInMonth.length > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-[11px] text-slate-600">
              {scheduledExamsList.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-slate-700">Exams:</span>
                  {scheduledExamsList.map(([code, dateIso]) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => jumpToDateKey(dateIso)}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                        selectedDateKey === dateIso
                          ? "border-amber-500 bg-amber-500 text-white"
                          : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                      }`}
                    >
                      <Flag className="h-2.5 w-2.5" aria-hidden="true" />
                      {code} · {dateIso}
                    </button>
                  ))}
                </div>
              )}

              {activeDaysInMonth.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  <span className="font-semibold text-slate-700">Active days:</span>
                  {activeDaysInMonth.slice(0, 8).map((item) => (
                    <button
                      key={item.dateKey}
                      type="button"
                      onClick={() => jumpToDateKey(item.dateKey)}
                      className={`cursor-pointer rounded-md border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums transition-colors ${
                        selectedDateKey === item.dateKey
                          ? "border-slate-900 bg-slate-900 text-white"
                          : item.tier === 3
                            ? "border-indigo-600 bg-indigo-600 text-white"
                            : item.tier === 2
                              ? "border-indigo-300 bg-indigo-100 text-indigo-900"
                              : "border-indigo-200 bg-indigo-50 text-indigo-800"
                      }`}
                      title={`${item.dateKey}: ${item.answered} questions`}
                    >
                      {item.day} ({item.answered}Q)
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Col: Selected Day Inspector & Exam Date Setter */}
        <aside className="flex flex-col gap-3.5 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div>
            <span className="text-[11px] font-medium text-slate-500">
              Selected day
            </span>
            <h3 className="mt-0.5 text-sm font-semibold text-slate-900">
              {formatReadableDate(selectedDateKey)}
            </h3>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-slate-200 bg-white p-2.5">
              <div className="text-[11px] font-semibold text-slate-500">Answered</div>
              <div className="mt-0.5 text-lg font-semibold text-slate-900 tabular-nums">
                {selectedEntry.answered}/{dailyTarget}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-2.5">
              <div className="text-[11px] font-semibold text-slate-500">Accuracy</div>
              <div className="mt-0.5 text-lg font-semibold text-slate-900 tabular-nums">
                {selectedEntry.answered > 0 ? `${selectedAcc}%` : "—"}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
            <Target
              className={`h-4 w-4 shrink-0 ${
                selectedEntry.answered >= dailyTarget
                  ? "text-emerald-600"
                  : "text-slate-400"
              }`}
            />
            <span className="text-slate-700">
              {selectedEntry.answered >= dailyTarget
                ? "Daily study goal completed!"
                : selectedEntry.answered > 0
                  ? `${dailyTarget - selectedEntry.answered} more to hit daily goal`
                  : "No study activity logged on this day"}
            </span>
          </div>

          {/* Exam date scheduling directly on the calendar */}
          <div className="border-t border-slate-200 pt-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">
                Scheduled Exams
              </span>
              {scheduledOnSelected.length > 0 && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                  {scheduledOnSelected.join(", ")}
                </span>
              )}
            </div>

            {onUpdateExamDate && (
              <div className="mt-2">
                <p className="text-[11px] text-slate-500">
                  Tap an exam below to set or clear its target date on{" "}
                  <strong className="text-slate-700">{selectedDateKey}</strong>:
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {ASSIGNABLE_EXAMS.map((ex) => {
                    const isSetHere = examDates[ex.code] === selectedDateKey;
                    return (
                      <button
                        key={ex.code}
                        type="button"
                        onClick={() =>
                          onUpdateExamDate(ex.code, isSetHere ? "" : selectedDateKey)
                        }
                        className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          isSetHere
                            ? "border-amber-500 bg-amber-500 text-white"
                            : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                        }`}
                      >
                        <span>{ex.label}</span>
                        {isSetHere && <Trash2 className="h-2.5 w-2.5" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
      )}
    </section>
  );
}
