"use client";

import { useMemo, useState } from "react";
import { Play } from "lucide-react";
import { Card } from "@/components/ui/Card";
import type { ProgressMap, QuestionMeta } from "@/types/question";

interface QuestionBankViewProps {
  questions: QuestionMeta[];
  progress: ProgressMap;
  selectedExam: string;
  launching: boolean;
  errorMessage: string;
  onStartPractice: (opts: { section: string; missedOnly: boolean; limit?: number }) => void;
}

const SECTIONS = ["all", "vocabulary", "grammar", "reading", "listening"] as const;

export function QuestionBankView({
  questions,
  progress,
  selectedExam,
  launching,
  errorMessage,
  onStartPractice,
}: QuestionBankViewProps) {
  const [sectionFilter, setSectionFilter] = useState<string>("all");
  const [missedOnly, setMissedOnly] = useState(false);

  // Coverage counts come from the content-free metadata index + the student's progress.
  // Prompts are never listed here — practice is served per session from the backend so
  // the question bank can't be browsed/scraped in bulk.
  const stats = useMemo(() => {
    const scoped = questions.filter((q) => {
      if (selectedExam !== "ALL" && q.exam.toUpperCase() !== selectedExam.toUpperCase()) {
        return false;
      }
      if (sectionFilter !== "all" && q.section.toLowerCase() !== sectionFilter) {
        return false;
      }
      return true;
    });
    let seen = 0;
    let missed = 0;
    let mastered = 0;
    for (const q of scoped) {
      const r = progress[q.id];
      if (r && r.times_seen > 0) {
        seen++;
        if (r.last_correct) mastered++;
        else missed++;
      }
    }
    return { total: scoped.length, seen, missed, mastered, unseen: scoped.length - seen };
  }, [questions, progress, selectedExam, sectionFilter]);

  const practiceCount = Math.min(missedOnly ? Math.max(stats.missed, 1) : stats.total, 20);
  const canPractice = stats.total > 0 && !(missedOnly && stats.missed === 0);

  return (
    <div className="space-y-4">
      <Card className="space-y-4 p-4">
        <div>
          <h2 className="text-base font-semibold text-nav">
            {selectedExam === "ALL" ? "All exams" : selectedExam} question bank
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Practice is delivered one secure session at a time. Pick a section and start —
            questions and answers stay on the server.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-400">Section:</span>
          {SECTIONS.map((sec) => (
            <button
              key={sec}
              type="button"
              onClick={() => setSectionFilter(sec)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium capitalize transition ${
                sectionFilter === sec
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {sec}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { label: "Total", value: stats.total },
            { label: "Seen", value: stats.seen },
            { label: "Missed", value: stats.missed },
            { label: "Mastered", value: stats.mastered },
          ].map((s) => (
            <div key={s.label} className="rounded-xl border border-slate-200/80 bg-white p-3 text-center">
              <div className="text-xl font-semibold tabular-nums text-slate-900">{s.value}</div>
              <div className="text-xs text-slate-500">{s.label}</div>
            </div>
          ))}
        </div>

        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={missedOnly}
            onChange={(e) => setMissedOnly(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300"
          />
          Focus on my missed questions
        </label>

        {errorMessage && (
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
            {errorMessage}
          </p>
        )}

        <button
          type="button"
          disabled={!canPractice || launching}
          onClick={() =>
            onStartPractice({ section: sectionFilter === "all" ? "ALL" : sectionFilter, missedOnly })
          }
          className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          <Play className="h-4 w-4" />
          {launching ? "Starting…" : `Practice ${practiceCount} question${practiceCount === 1 ? "" : "s"}`}
        </button>
      </Card>
    </div>
  );
}
