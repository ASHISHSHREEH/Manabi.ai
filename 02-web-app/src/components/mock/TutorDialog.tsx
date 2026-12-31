"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, Loader2, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { explainQuestion, type TutorExplanation } from "@/lib/tutorApi";
import type { MockGradedQuestionReview } from "@/types/question";

interface TutorDialogProps {
  attemptId: string;
  question: MockGradedQuestionReview;
  onClose: () => void;
}

type State =
  | { step: "loading" }
  | { step: "error"; message: string }
  | { step: "answer"; answer: TutorExplanation };

const SLOW_AFTER_MS = 12_000;

export function TutorDialog({ attemptId, question, onClose }: TutorDialogProps) {
  const { locale } = useI18n();
  const [state, setState] = useState<State>({ step: "loading" });
  const [slow, setSlow] = useState(false);
  const open = useRef(true);
  const closeButton = useRef<HTMLButtonElement>(null);

  const ask = useCallback(async () => {
    setState({ step: "loading" });
    let next: State;
    try {
      const answer = await explainQuestion(attemptId, question.question_id, locale);
      next = { step: "answer", answer };
    } catch (err) {
      next = { step: "error", message: err instanceof Error ? err.message : "Please try again." };
    }
    if (open.current) setState(next);
  }, [attemptId, question.question_id, locale]);

  useEffect(() => {
    open.current = true;
    void ask();
    return () => {
      open.current = false;
    };
  }, [ask]);

  useEffect(() => {
    setSlow(false);
    if (state.step !== "loading") return;
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [state.step]);

  useEffect(() => {
    closeButton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const chosen = question.options.find((o) => o.id === question.selected_option_id);
  const correct = question.options.find((o) => o.is_correct);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tutor-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[85dvh] w-full max-w-lg flex-col rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <div className="flex items-center gap-2 text-indigo-900">
            <Bot className="h-5 w-5 text-indigo-600" />
            <h3 id="tutor-title" className="text-base font-semibold">
              Manabi AI · Q{question.index + 1}
            </h3>
          </div>
          <button
            ref={closeButton}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="cursor-pointer rounded-lg p-2 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-4 text-sm text-slate-800" aria-live="polite">
          {state.step === "loading" && (
            <p className="flex items-center gap-2 py-6 text-slate-600">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
              {slow
                ? "Gemini is busy, so this one takes longer. It can take over a minute."
                : "Writing your explanation…"}
            </p>
          )}

          {state.step === "error" && (
            <div className="space-y-3">
              <p>{state.message}</p>
              <button
                type="button"
                onClick={() => void ask()}
                className="h-11 cursor-pointer rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Try again
              </button>
            </div>
          )}

          {state.step === "answer" && (
            <div className="space-y-3">
              {state.answer.needs_check && (
                <p className="rounded-xl bg-amber-50 p-3 text-amber-900">
                  Manabi AI is not sure this question is right. It has been reported for checking.
                </p>
              )}
              {!question.is_correct && state.answer.your_choice && (
                <Part
                  tone="border-rose-200 bg-rose-50"
                  title={chosen ? `Your choice: ${chosen.text}` : "You left this blank"}
                  text={state.answer.your_choice}
                />
              )}
              <Part
                tone="border-emerald-200 bg-emerald-50"
                title={`Correct: ${correct?.text ?? ""}`}
                text={state.answer.correct_choice}
              />
              <Part
                tone="border-indigo-200 bg-indigo-50"
                title="Remember"
                text={state.answer.remember}
              />
              <p className="text-xs text-slate-500">
                Written by AI, so it can be wrong. Your score does not depend on it.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Part({ tone, title, text }: { tone: string; title: string; text: string }) {
  return (
    <section className={`rounded-xl border p-3 ${tone}`}>
      <h4 className="jp-text font-semibold text-slate-900">{title}</h4>
      <p className="jp-text mt-1 whitespace-pre-line">{text}</p>
    </section>
  );
}
