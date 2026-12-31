"use client";

import { useEffect, useRef, useState } from "react";
import {
  discardMockAttempt,
  fetchAttemptResults,
  fetchExamCatalog,
  fetchMockHistory,
  pauseMockAttemptBeacon,
  resumeMockAttempt,
  saveMockAnswer,
  startMockAttempt,
  submitMockAttempt,
  type MockBackendMode,
} from "@/lib/mockApi";
import { AnswerSaver } from "@/lib/answerSaver";
import type {
  ExamCatalogItem,
  MockAttemptHistoryItem,
  MockAttemptResult,
  MockAttemptState,
} from "@/types/question";
import { MockLobby } from "@/components/mock/MockLobby";
import { MockResults } from "@/components/mock/MockResults";
import { MockRunner } from "@/components/mock/MockRunner";
import {
  FULL_BAR_MS,
  SHOW_AFTER_MS,
  SubmittingOverlay,
} from "@/components/mock/SubmittingOverlay";

interface MockExamViewProps {
  isAuthenticated: boolean;
  initialExamCode: string;
  onRefreshServerProgress: () => Promise<void>;
  onPracticeWeakestSection: (examCode: string, section: string) => void;
  onAttemptActiveChange?: (active: boolean) => void;
  onOpenAuth: (tab: "login" | "signup") => void;
}

export function MockExamView({
  isAuthenticated,
  initialExamCode,
  onRefreshServerProgress,
  onPracticeWeakestSection,
  onAttemptActiveChange,
  onOpenAuth,
}: MockExamViewProps) {
  const [backendMode, setBackendMode] = useState<MockBackendMode>(
    isAuthenticated ? "fastapi" : "guest-memory"
  );
  const [exams, setExams] = useState<ExamCatalogItem[]>([]);
  const [history, setHistory] = useState<MockAttemptHistoryItem[]>([]);
  const [activeAttempt, setActiveAttempt] = useState<MockAttemptState | null>(null);
  const [activeResult, setActiveResult] = useState<MockAttemptResult | null>(null);
  const [loadingStart, setLoadingStart] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [graded, setGraded] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  // Tracks the live (unsubmitted) attempt id so we can freeze its clock if the student
  // navigates away from the whole view. Cleared on submit/exit so a finished attempt is
  // never re-paused on unmount.
  const liveAttemptIdRef = useRef<string | null>(null);

  // Saves the live attempt's answers; replaced whenever an attempt is opened.
  const answerSaverRef = useRef<AnswerSaver | null>(null);
  // Set after a submit was held back over unsaved answers, so a second press goes through.
  const warnedUnsavedRef = useRef(false);

  function openAttempt(attempt: MockAttemptState) {
    // Attempts only exist on the server, even if the lobby could not load its catalog.
    setBackendMode("fastapi");
    answerSaverRef.current = new AnswerSaver((questionId, payload) =>
      saveMockAnswer("fastapi", attempt.id, questionId, payload)
    );
    warnedUnsavedRef.current = false;
    setActiveResult(null);
    setActiveAttempt(attempt);
  }

  async function refreshLobbyData() {
    // Loaded separately so that one failing does not blank out the other.
    const [catalogRes, historyRes] = await Promise.all([
      fetchExamCatalog(),
      fetchMockHistory(isAuthenticated).catch(() => null),
    ]);
    setBackendMode(isAuthenticated ? catalogRes.mode : "guest-memory");
    if (catalogRes.exams.length > 0) setExams(catalogRes.exams);
    if (historyRes) setHistory(historyRes.history);
    if (isAuthenticated && (catalogRes.exams.length === 0 || !historyRes)) {
      setErrorMessage(
        "Could not load everything from the server. It may be waking up; reopen this page in a minute."
      );
    }
  }

  useEffect(() => {
    setActiveAttempt(null);
    setActiveResult(null);
    void refreshLobbyData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  // Tell the shell whether a timed attempt is live so it can hide the mobile tab bar.
  // Clear it on unmount (e.g. navigating away) so the bar reappears everywhere else.
  useEffect(() => {
    onAttemptActiveChange?.(activeAttempt !== null);
    liveAttemptIdRef.current =
      activeAttempt && activeAttempt.status === "in_progress" ? activeAttempt.id : null;
  }, [activeAttempt, onAttemptActiveChange]);

  // The exam and its result each start at the top, not wherever the last screen was scrolled
  // to: the exam bar would cover the start of the first question.
  const liveAttemptId = activeAttempt?.id ?? null;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [liveAttemptId]);

  // Navigating away from the Mock view entirely (switching nav tabs, closing the app)
  // unmounts this component. If a live attempt is still open, freeze its clock so the
  // student can resume right where they left off instead of bleeding timer while away.
  useEffect(() => {
    return () => {
      onAttemptActiveChange?.(false);
      if (liveAttemptIdRef.current) {
        pauseMockAttemptBeacon(liveAttemptIdRef.current);
        liveAttemptIdRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleStartMock(opts: {
    examCode: string;
    mode: "full" | "section";
    section?: string;
    questionLimit?: number;
  }) {
    setErrorMessage("");
    setLoadingStart(true);
    try {
      const { attempt } = await startMockAttempt(
        {
          exam_code: opts.examCode,
          mode: opts.mode,
          section: opts.section,
          question_limit: opts.questionLimit,
        },
        isAuthenticated
      );
      openAttempt(attempt);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not start mock exam."
      );
    } finally {
      setLoadingStart(false);
    }
  }

  async function handleUpdateAnswer(opts: {
    questionId: string;
    selectedOptionId: string | null;
    markedForReview: boolean;
    timeSpentSec: number;
  }) {
    if (!activeAttempt) return;
    setActiveAttempt((prev) =>
      prev
        ? {
            ...prev,
            questions: prev.questions.map((q) =>
              q.question_id === opts.questionId
                ? {
                    ...q,
                    selected_option_id: opts.selectedOptionId,
                    marked_for_review: opts.markedForReview,
                    time_spent_sec: opts.timeSpentSec,
                  }
                : q
            ),
          }
        : null
    );
    await answerSaverRef.current?.save(opts.questionId, {
      selected_option_id: opts.selectedOptionId,
      marked_for_review: opts.markedForReview,
      time_spent_sec: opts.timeSpentSec,
    });
  }

  async function handleSubmitExam(totalTimeSec: number, timeIsUp: boolean) {
    if (!activeAttempt || submitting) return;
    const submittedAt = Date.now();
    setSubmitting(true);
    setErrorMessage("");
    try {
      // Answers whose save failed earlier would otherwise be graded as blank.
      const unsaved = (await answerSaverRef.current?.flush()) ?? 0;
      if (unsaved > 0 && !timeIsUp && !warnedUnsavedRef.current) {
        warnedUnsavedRef.current = true;
        setErrorMessage(
          `${unsaved} answer${unsaved === 1 ? "" : "s"} could not be saved. Check your connection and submit again. If saving still fails, your exam is graded without ${unsaved === 1 ? "it" : "them"}.`
        );
        return;
      }
      const result = await submitMockAttempt(
        "fastapi",
        activeAttempt,
        totalTimeSec
      );
      // Graded, so leaving the page from here on must not pause it.
      liveAttemptIdRef.current = null;
      // If the progress card is showing, let its bar fill up before the result opens.
      if (Date.now() - submittedAt >= SHOW_AFTER_MS) {
        setGraded(true);
        await new Promise((resolve) => setTimeout(resolve, FULL_BAR_MS));
      }
      setActiveAttempt(null);
      setActiveResult(result);
      void refreshLobbyData();
      // The exam is already graded, so a failed refresh here must not look like a failed submit.
      void onRefreshServerProgress().catch(() => {});
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to submit mock exam."
      );
    } finally {
      setSubmitting(false);
      setGraded(false);
    }
  }

  async function handleResumeAttempt(attemptId: string) {
    if (resuming) return;
    setErrorMessage("");
    setResuming(true);
    try {
      openAttempt(await resumeMockAttempt(attemptId));
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Could not resume that mock exam. Please try again."
      );
      void refreshLobbyData();
    } finally {
      setResuming(false);
    }
  }

  async function handleDiscardAttempt(attemptId: string) {
    setErrorMessage("");
    try {
      await discardMockAttempt(attemptId);
    } catch {
      // Non-fatal: even if the discard call fails, refreshing re-reads server truth.
    } finally {
      void refreshLobbyData();
    }
  }

  // Leaving a live attempt (Exit button): freeze the clock server-side, then return to
  // the lobby where it will show up as resumable.
  function handleExitAttempt() {
    if (activeAttempt && activeAttempt.status === "in_progress") {
      void answerSaverRef.current?.flush();
      pauseMockAttemptBeacon(activeAttempt.id);
    }
    liveAttemptIdRef.current = null;
    setActiveAttempt(null);
    void refreshLobbyData();
  }

  async function handleOpenHistoryResult(attemptId: string) {
    setErrorMessage("");
    const res = await fetchAttemptResults("fastapi", attemptId);
    if (res) {
      setActiveAttempt(null);
      setActiveResult(res);
    } else {
      setErrorMessage("Could not load that result. Please try again.");
    }
  }

  // Mock exams are account-only: scoring and the answer key stay server-side, and
  // results must be saved to a student record. Guests see a sign-in gate instead.
  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <h2 className="text-lg font-semibold text-nav">Mock exams need an account</h2>
        <p className="mt-2 text-sm text-slate-600">
          Full timed mock exams are graded securely on the server and saved to your
          progress. Create a free account or log in to take one. You can keep practicing
          questions and flashcards as a guest.
        </p>
        <div className="mt-5 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => onOpenAuth("login")}
            className="inline-flex h-10 items-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            Log in
          </button>
          <button
            type="button"
            onClick={() => onOpenAuth("signup")}
            className="inline-flex h-10 items-center rounded-xl bg-brand px-4 text-sm font-semibold text-white hover:opacity-90"
          >
            Sign up free
          </button>
        </div>
      </div>
    );
  }

  if (activeAttempt) {
    return (
      <>
        {/* Answers changed after grading starts would not count, so the exam is locked. */}
        <div inert={submitting}>
          <MockRunner
            attempt={activeAttempt}
            submitting={submitting}
            errorMessage={errorMessage}
            onUpdateAnswer={handleUpdateAnswer}
            onSubmitExam={handleSubmitExam}
            onExitAttempt={handleExitAttempt}
            onPauseAttempt={() => pauseMockAttemptBeacon(activeAttempt.id)}
          />
        </div>
        <SubmittingOverlay open={submitting} graded={graded} />
      </>
    );
  }

  if (activeResult) {
    return (
      <MockResults
        result={activeResult}
        onBackToLobby={() => {
          setActiveResult(null);
          if (exams.length === 0) void refreshLobbyData();
        }}
        onPracticeWeakestSection={onPracticeWeakestSection}
      />
    );
  }

  return (
    <MockLobby
      exams={exams}
      isAuthenticated={isAuthenticated}
      backendMode={backendMode}
      history={history}
      initialExamCode={initialExamCode === "ALL" ? "JFT" : initialExamCode}
      loadingStart={loadingStart}
      resuming={resuming}
      errorMessage={errorMessage}
      onStartMock={handleStartMock}
      onOpenHistoryResult={handleOpenHistoryResult}
      onResumeAttempt={handleResumeAttempt}
      onDiscardAttempt={handleDiscardAttempt}
      onOpenAuth={onOpenAuth}
    />
  );
}
