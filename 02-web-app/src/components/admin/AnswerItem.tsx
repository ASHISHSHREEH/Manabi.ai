"use client";

import { useState, type ReactNode } from "react";
import { CheckCircle2, ChevronDown, CircleDashed, XCircle } from "lucide-react";
import { reviewSummary } from "@/lib/mockReview";
import { splitListeningPrompt } from "@/lib/quiz";
import { getScenePicture } from "@/lib/scenePictures";
import { QuestionAudio } from "@/components/ui/QuestionAudio";
import { ScenePicture } from "@/components/ui/ScenePicture";
import type { MockGradedOptionReview } from "@/types/question";

interface AnswerItemProps {
  question: {
    question_id: string;
    exam_code: string;
    section: string;
    prompt: string;
    explanation: string;
    audio_url?: string | null;
    options: MockGradedOptionReview[];
  };
  /** "empty": left without an answer in a mock. */
  result: "right" | "wrong" | "empty";
  /** The option the student picked, when it is known. */
  pickedId: string | null;
  /** Small text above the question, such as who answered and when. */
  meta: ReactNode;
  note?: string;
  /** Shown under the choices when the question is open. */
  footer?: ReactNode;
}

/** One answered question: right or wrong at a glance, the choices when opened. */
export function AnswerItem({ question: q, result, pickedId, meta, note, footer }: AnswerItemProps) {
  const [open, setOpen] = useState(false);
  const picture = getScenePicture(q.question_id, q.prompt);
  const prompt = picture?.promptWithoutScene ?? q.prompt;
  const transcript = q.audio_url ? splitListeningPrompt(prompt).transcript : "";

  return (
    <li className="py-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full cursor-pointer items-start gap-2.5 text-left"
      >
        {result === "empty" ? (
          <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-label="Left empty" />
        ) : result === "right" ? (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-label="Right" />
        ) : (
          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-label="Wrong" />
        )}
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-slate-500">
            {meta} · {q.exam_code} <span className="capitalize">{q.section}</span>
          </span>
          <span
            className={`jp-text mt-0.5 block whitespace-pre-line text-sm font-medium text-slate-900 ${open ? "" : "line-clamp-2"}`}
          >
            {open && !q.audio_url ? prompt : reviewSummary(prompt, q.audio_url)}
          </span>
        </span>
        <ChevronDown
          className={`mt-0.5 h-4 w-4 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="mt-3 space-y-2 pl-6.5">
          <QuestionAudio src={q.audio_url} />
          <ScenePicture picture={picture} />
          {transcript && (
            <details className="text-sm text-slate-600">
              <summary className="cursor-pointer select-none">Show transcript</summary>
              <p className="jp-text mt-2 whitespace-pre-wrap">{transcript}</p>
            </details>
          )}
          {note && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
              {note}
            </p>
          )}
          {q.options.map((o, i) => (
            <div
              key={o.id}
              className={`rounded-lg border px-3 py-2 text-sm ${
                o.is_correct
                  ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                  : o.id === pickedId
                    ? "border-rose-300 bg-rose-50 text-rose-950"
                    : "border-slate-200 bg-white text-slate-700"
              }`}
            >
              <span className="jp-text">
                {i + 1}. {o.text}
              </span>
              {o.is_correct && <strong className="ml-2 text-xs">Right answer</strong>}
              {o.id === pickedId && <strong className="ml-2 text-xs">Student chose this</strong>}
            </div>
          ))}
          {q.explanation && (
            <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
              <strong>Explanation:</strong> {q.explanation}
            </p>
          )}
          {footer}
        </div>
      )}
    </li>
  );
}
