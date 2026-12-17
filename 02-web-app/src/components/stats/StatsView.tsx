"use client";

import { useState } from "react";
import { Download, Flame, LogIn, ShieldAlert, Target, Trash2, Trophy, UserPlus } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { StudyCalendar } from "@/components/calendar/StudyCalendarLazy";
import { WeeklyAnalytics } from "@/components/stats/WeeklyAnalytics";
import type { ExamBreakdown, SectionBreakdown, WeeklyDayPoint } from "@/lib/analytics";
import type { DailyActivityMap } from "@/types/question";

interface StatsViewProps {
  isAuthenticated: boolean;
  totalQuestions: number;
  totalAttempts: number;
  uniqueSeen: number;
  accuracyPct: number;
  streakDays: number;
  dailyTarget: number;
  dailyActivity: DailyActivityMap;
  examDates: Record<string, string>;
  exams: ExamBreakdown[];
  sections: SectionBreakdown[];
  weeklySeries: WeeklyDayPoint[];
  onUpdateDailyTarget: (target: number) => void;
  onUpdateExamDate: (exam: string, dateIso: string) => void;
  onExportBackup: () => void;
  onResetProgress: () => void;
  onOpenAuth: (tab: "login" | "signup") => void;
}

export function StatsView({
  isAuthenticated,
  totalQuestions,
  totalAttempts,
  uniqueSeen,
  accuracyPct,
  streakDays,
  dailyTarget,
  dailyActivity,
  examDates,
  exams,
  sections,
  weeklySeries,
  onUpdateDailyTarget,
  onUpdateExamDate,
  onExportBackup,
  onResetProgress,
  onOpenAuth,
}: StatsViewProps) {
  const [statusMessage, setStatusMessage] = useState("");

  return (
    <div className="space-y-5">
      {!isAuthenticated && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-950">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              <strong>Guest Session Stats:</strong> These metrics reflect temporary practice in memory and will clear when you refresh. Sign in to save permanent learning history.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenAuth("login")}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 font-semibold text-slate-800 sm:min-h-0 sm:h-8"
            >
              <LogIn className="h-3 w-3" /> Log In
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth("signup")}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg bg-brand px-3 font-semibold text-white sm:min-h-0 sm:h-8"
            >
              <UserPlus className="h-3 w-3" /> Sign Up
            </button>
          </div>
        </div>
      )}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <Card className="flex items-center justify-between p-4">
          <div>
            <p className="text-xs font-medium text-slate-500">Streak</p>
            <p className="mt-1 text-2xl font-semibold text-slate-900">
              {streakDays} {streakDays === 1 ? "day" : "days"}
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
            <Flame className="h-5 w-5" />
          </div>
        </Card>

        <Card className="flex items-center justify-between p-4">
          <div>
            <p className="text-xs font-medium text-slate-500">Coverage</p>
            <p className="mt-1 text-2xl font-semibold text-slate-900">
              {uniqueSeen}/{totalQuestions}
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
            <Trophy className="h-5 w-5" />
          </div>
        </Card>

        <Card className="flex items-center justify-between p-4">
          <div>
            <p className="text-xs font-medium text-slate-500">Overall Accuracy</p>
            <p className="mt-1 text-2xl font-semibold text-slate-900">
              {totalAttempts > 0 ? `${accuracyPct}%` : "—"}
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <Target className="h-5 w-5" />
          </div>
        </Card>
      </div>

      <WeeklyAnalytics data={weeklySeries} />

      <StudyCalendar
        dailyActivity={dailyActivity}
        dailyTarget={dailyTarget}
        examDates={examDates}
        onUpdateExamDate={onUpdateExamDate}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="space-y-3.5">
          <h3 className="text-base font-semibold text-slate-900">By Exam</h3>
          <div className="space-y-3">
            {exams.map((ex) => (
              <div key={ex.exam} className="space-y-1.5">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-semibold text-slate-800">{ex.exam}</span>
                  <span className="text-xs text-slate-500">
                    {ex.seen}/{ex.total} seen ·{" "}
                    {ex.seen > 0 ? `${ex.accuracy}% accuracy` : "No attempts"}
                  </span>
                </div>
                <ProgressBar
                  value={ex.seen}
                  max={ex.total || 1}
                  barClassName="bg-indigo-600"
                />
              </div>
            ))}
          </div>
        </Card>

        <Card className="space-y-3.5">
          <h3 className="text-base font-semibold text-slate-900">By Section</h3>
          <div className="space-y-3">
            {sections.map((sec) => (
              <div key={sec.section} className="space-y-1.5">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-semibold capitalize text-slate-800">
                    {sec.section}
                  </span>
                  <span className="text-xs text-slate-500">
                    {sec.total} Qs ·{" "}
                    {sec.attempts > 0
                      ? `${sec.correct}/${sec.attempts} (${sec.accuracy}%)`
                      : "Not started"}
                  </span>
                </div>
                <ProgressBar
                  value={sec.accuracy}
                  max={100}
                  barClassName={
                    sec.attempts === 0
                      ? "bg-slate-200"
                      : sec.accuracy >= 80
                        ? "bg-emerald-500"
                        : "bg-amber-500"
                  }
                />
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card className="space-y-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            Daily Goal &amp; Account Data
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            {isAuthenticated
              ? "Your study progress, mistake bank, and exam attempts are saved securely to your account."
              : "Guest progress is temporary and is never written to localStorage or the database."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-semibold text-slate-600">
            Daily Target:
          </span>
          {[10, 20, 30, 50].map((num) => (
            <button
              key={num}
              type="button"
              onClick={() => onUpdateDailyTarget(num)}
              className={`inline-flex min-h-11 items-center justify-center rounded-xl border px-3.5 text-xs font-semibold transition sm:min-h-0 sm:py-1.5 ${
                dailyTarget === num
                  ? "border-brand bg-brand text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {num} Qs
            </button>
          ))}
        </div>

        {isAuthenticated ? (
          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                onExportBackup();
                setStatusMessage("Downloaded JSON backup.");
              }}
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-nav px-3.5 py-2 text-xs font-semibold text-white hover:bg-nav-soft"
            >
              <Download className="h-3.5 w-3.5" />
              Export Backup
            </button>

            <button
              type="button"
              onClick={() => {
                onResetProgress();
                setStatusMessage("Student progress cleared from your account.");
              }}
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 sm:ml-auto"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Reset Account Progress
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => onOpenAuth("signup")}
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-strong"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Create Account to Save Progress
            </button>
          </div>
        )}

        {statusMessage && (
          <p className="text-xs font-medium text-indigo-700">{statusMessage}</p>
        )}
      </Card>
    </div>
  );
}
