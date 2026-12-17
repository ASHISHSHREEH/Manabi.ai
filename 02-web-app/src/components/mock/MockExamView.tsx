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
import type {
  ExamCatalogItem,
  MockAttemptHistoryItem,
  MockAttemptResult,
  MockAttemptState,
} from "@/types/question";
import { MockLobby } from "@/components/mock/MockLobby";
import { MockResults } from "@/components/mock/MockResults";
import { MockRunner } from "@/components/mock/MockRunner";

interface MockExamViewProps {
  isAuthenticated: boolean;
  initialExamCode: string;
  onSyncAnswerToLocalProgress: (questionId: string, isCorrect: boolean) => void;
  onRefreshServerProgress: () => Promise<void>;
  onPracticeWeakestSection: (examCode: string, section: string) => void;
  onAttemptActiveChange?: (active: boolean) => void;
  onOpenAuth: (tab: "login" | "signup") => void;
}

export function MockExamView({
  isAuthenticated,
  initialExamCode,
  onSyncAnswerToLocalProgress,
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
  const [resuming, setResuming] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  // Tracks the live (unsubmitted) attempt id so we can freeze its clock if the student
  // navigates away from the whole view. Cleared on submit/exit so a finished attempt is
  // never re-paused on unmount.
  const liveAttemptIdRef = useRef<string | null>(null);

  async function refreshLobbyData() {
    const [catalogRes, historyRes] = await Promise.all([
      fetchExamCatalog(),
      fetchMockHistory(isAuthenticated),
    ]);
    setBackendMode(isAuthenticated ? catalogRes.mode : "guest-memory");
    setExams(catalogRes.exams);
    setHistory(historyRes.history);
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
      const { backend, attempt } = await startMockAttempt(
        {
          exam_code: opts.examCode,
          mode: opts.mode,
          section: opts.section,
          question_limit: opts.questionLimit,
        },
        isAuthenticated
      );
      setBackendMode(backend);
      setActiveResult(null);
      setActiveAttempt(attempt);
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
    await saveMockAnswer(backendMode, activeAttempt.id, opts.questionId, {
      selected_option_id: opts.selectedOptionId,
      marked_for_review: opts.markedForReview,
      time_spent_sec: opts.timeSpentSec,
    });
  }

  async function handleSubmitExam(totalTimeSec: number) {
    if (!activeAttempt || submitting) return;
    setSubmitting(true);
    setErrorMessage("");
    try {
      const result = await submitMockAttempt(
        backendMode,
        activeAttempt,
        totalTimeSec
      );
      if (isAuthenticated && backendMode === "fastapi") {
        await onRefreshServerProgress();
      } else {
        for (const q of result.questions) {
          onSyncAnswerToLocalProgress(q.question_id, q.is_correct);
        }
      }
      setActiveAttempt(null);
      setActiveResult(result);
      void refreshLobbyData();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to submit mock exam."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResumeAttempt(attemptId: string) {
    if (resuming) return;
    setErrorMessage("");
    setResuming(true);
    try {
      const attempt = await resumeMockAttempt(attemptId);
      setActiveResult(null);
      setActiveAttempt(attempt);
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
      pauseMockAttemptBeacon(activeAttempt.id);
    }
    liveAttemptIdRef.current = null;
    setActiveAttempt(null);
    void refreshLobbyData();
  }

  async function handleOpenHistoryResult(attemptId: string) {
    setErrorMessage("");
    const res = await fetchAttemptResults(backendMode, attemptId);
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
      <MockRunner
        attempt={activeAttempt}
        submitting={submitting}
        errorMessage={errorMessage}
        onUpdateAnswer={handleUpdateAnswer}
        onSubmitExam={handleSubmitExam}
        onExitAttempt={handleExitAttempt}
        onPauseAttempt={() => pauseMockAttemptBeacon(activeAttempt.id)}
      />
    );
  }

  if (activeResult) {
    return (
      <MockResults
        result={activeResult}
        onBackToLobby={() => setActiveResult(null)}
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
