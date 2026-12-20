"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildWeeklySeries,
  calculateBestStreakDays,
  computeExamBreakdowns,
  computeLevelSnapshot,
  computeSummaryStats,
} from "@/lib/analytics";
import {
  fetchCurrentUser,
  fetchStudentProgress,
  loginAccount,
  logoutAccount,
  recordStudentAnswerApi,
  registerAccount,
  resetStudentProgressApi,
  updateStudentSettingsApi,
  type StudentProgressSnapshot,
} from "@/lib/authApi";
import {
  buildBackupJson,
  DEFAULT_EXAM_DATES,
  DEFAULT_GUEST_NAME,
  DEFAULT_STUDY_STATE,
  getLocalDateKey,
  saveAuthToken,
} from "@/lib/storage";
import type {
  AuthMode,
  AuthUser,
  ProgressMap,
  QuestionMeta,
  UserStudyState,
} from "@/types/question";

function snapshotToStudyState(snap: StudentProgressSnapshot): UserStudyState {
  return {
    dailyActivity: snap.daily_activity ?? {},
    dailyTarget: snap.daily_target || 20,
    tasks: DEFAULT_STUDY_STATE.tasks,
    profileName: snap.profile_name || DEFAULT_GUEST_NAME,
    examDates:
      snap.exam_dates && Object.keys(snap.exam_dates).length > 0
        ? snap.exam_dates
        : DEFAULT_EXAM_DATES,
    lastBackupAt: snap.last_backup_at ?? undefined,
    lastSession: snap.last_session ?? undefined,
  };
}

/**
 * Manages study state cleanly with strict separation:
 * - Guest Mode: purely in-memory React state (no DB writes, no localStorage writes).
 * - Registered Student Mode: authoritative persistence in Neon PostgreSQL via FastAPI.
 */
export function useStudyState(questions: QuestionMeta[], selectedExam: string) {
  const [authMode, setAuthMode] = useState<AuthMode>("loading");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [guestConfirmed, setGuestConfirmed] = useState(false);

  const [progress, setProgress] = useState<ProgressMap>({});
  const [studyState, setStudyState] = useState<UserStudyState>(DEFAULT_STUDY_STATE);
  const sessionGenRef = useRef(0);
  const mutationSeqRef = useRef(0);

  const applyServerSnapshot = useCallback((snap: StudentProgressSnapshot) => {
    setProgress(snap.progress ?? {});
    setStudyState(snapshotToStudyState(snap));
  }, []);

  const refreshServerProgress = useCallback(async () => {
    const gen = sessionGenRef.current;
    try {
      const snap = await fetchStudentProgress();
      if (gen === sessionGenRef.current) {
        applyServerSnapshot(snap);
      }
    } catch {
      // Ignore transient network errors
    }
  }, [applyServerSnapshot]);

  // On mount: hydrate ONLY if a valid authenticated session token exists
  useEffect(() => {
    let cancelled = false;
    const gen = ++sessionGenRef.current;
    async function initAuth() {
      const me = await fetchCurrentUser();
      if (cancelled || gen !== sessionGenRef.current) return;
      if (!me.authenticated || !me.user) {
        saveAuthToken(null);
        setUser(null);
        setAuthMode("guest");
        setProgress({});
        setStudyState(DEFAULT_STUDY_STATE);
        return;
      }
      setUser(me.user);
      setAuthMode("authenticated");
      try {
        const snap = await fetchStudentProgress();
        if (!cancelled && gen === sessionGenRef.current) applyServerSnapshot(snap);
      } catch {
        // Keep authenticated user profile even if snapshot fetch hiccups
      }
    }
    void initAuth();
    return () => {
      cancelled = true;
    };
  }, [applyServerSnapshot]);

  const summary = useMemo(
    () => computeSummaryStats(questions, progress, studyState.dailyActivity),
    [questions, progress, studyState.dailyActivity]
  );

  const levelSnapshot = useMemo(
    () => computeLevelSnapshot(questions, progress, selectedExam),
    [questions, progress, selectedExam]
  );

  const examBreakdowns = useMemo(
    () => computeExamBreakdowns(questions, progress),
    [questions, progress]
  );

  const allSectionBreakdowns = useMemo(
    () => computeLevelSnapshot(questions, progress, "ALL").sections,
    [questions, progress]
  );

  const weeklySeries = useMemo(
    () => buildWeeklySeries(studyState.dailyActivity),
    [studyState.dailyActivity]
  );

  const bestStreakDays = useMemo(
    () => calculateBestStreakDays(studyState.dailyActivity, summary.streakDays),
    [studyState.dailyActivity, summary.streakDays]
  );

  async function loginStudent(email: string, password: string) {
    const auth = await loginAccount({ email, password });
    const gen = ++sessionGenRef.current;
    mutationSeqRef.current++;
    setUser(auth.user);
    setAuthMode("authenticated");
    const snap = await fetchStudentProgress();
    if (gen === sessionGenRef.current) applyServerSnapshot(snap);
  }

  async function registerStudent(email: string, password: string, displayName: string) {
    const auth = await registerAccount({
      email,
      password,
      display_name: displayName,
    });
    const gen = ++sessionGenRef.current;
    mutationSeqRef.current++;
    setUser(auth.user);
    setAuthMode("authenticated");
    const snap = await fetchStudentProgress();
    if (gen === sessionGenRef.current) applyServerSnapshot(snap);
  }

  async function logoutStudent() {
    sessionGenRef.current++;
    mutationSeqRef.current++;
    await logoutAccount();
    setUser(null);
    setAuthMode("guest");
    setGuestConfirmed(false);
    setProgress({});
    setStudyState(DEFAULT_STUDY_STATE);
  }

  function continueAsGuest() {
    setGuestConfirmed(true);
  }

  function recordAnswer(
    questionId: string,
    isCorrect: boolean,
    selectedOptionId: string | null = null
  ) {
    const dateKey = getLocalDateKey();

    // Update immediate React memory for both Guest & Registered modes
    setProgress((prev) => {
      const existing = prev[questionId];
      return {
        ...prev,
        [questionId]: {
          times_seen: (existing?.times_seen ?? 0) + 1,
          times_correct: (existing?.times_correct ?? 0) + (isCorrect ? 1 : 0),
          last_seen: dateKey,
          last_correct: isCorrect,
        },
      };
    });
    setStudyState((prev) => {
      const prevDay = prev.dailyActivity[dateKey] ?? { answered: 0, correct: 0 };
      return {
        ...prev,
        dailyActivity: {
          ...prev.dailyActivity,
          [dateKey]: {
            answered: prevDay.answered + 1,
            correct: prevDay.correct + (isCorrect ? 1 : 0),
          },
        },
      };
    });

    // ONLY registered students persist answers to Neon PostgreSQL
    if (authMode === "authenticated") {
      const gen = sessionGenRef.current;
      const seq = ++mutationSeqRef.current;
      void recordStudentAnswerApi({
        question_id: questionId,
        ...(selectedOptionId ? { selected_option_id: selectedOptionId } : {}),
        is_correct: isCorrect,
        date_key: dateKey,
      })
        .then((snap) => {
          if (gen === sessionGenRef.current && seq === mutationSeqRef.current) {
            applyServerSnapshot(snap);
          }
        })
        .catch(() => {
          // Optimistic UI remains consistent; ignore transient network drops
        });
    }
  }

  function updateDailyTarget(target: number) {
    const safeTarget = Math.max(5, Math.min(200, Math.round(target)));
    setStudyState((prev) => ({ ...prev, dailyTarget: safeTarget }));
    if (authMode === "authenticated") {
      const gen = sessionGenRef.current;
      const seq = ++mutationSeqRef.current;
      void updateStudentSettingsApi({ daily_target: safeTarget })
        .then((snap) => {
          if (gen === sessionGenRef.current && seq === mutationSeqRef.current) {
            applyServerSnapshot(snap);
          }
        })
        .catch(() => {});
    }
  }

  function updateProfileName(name: string) {
    const clean = name.trim() || DEFAULT_GUEST_NAME;
    setStudyState((prev) => ({ ...prev, profileName: clean }));
    if (authMode === "authenticated") {
      const gen = sessionGenRef.current;
      const seq = ++mutationSeqRef.current;
      void updateStudentSettingsApi({ display_name: clean })
        .then((snap) => {
          if (gen === sessionGenRef.current && seq === mutationSeqRef.current) {
            applyServerSnapshot(snap);
          }
        })
        .catch(() => {});
    }
  }

  function updateExamDate(exam: string, dateIso: string) {
    setStudyState((prev) => {
      const nextDates = { ...(prev.examDates ?? DEFAULT_EXAM_DATES) };
      if (dateIso.trim()) {
        nextDates[exam] = dateIso.trim();
      } else {
        delete nextDates[exam];
      }
      if (authMode === "authenticated") {
        const gen = sessionGenRef.current;
        const seq = ++mutationSeqRef.current;
        void updateStudentSettingsApi({ exam_dates: nextDates })
          .then((snap) => {
            if (gen === sessionGenRef.current && seq === mutationSeqRef.current) {
              applyServerSnapshot(snap);
            }
          })
          .catch(() => {});
      }
      return { ...prev, examDates: nextDates };
    });
  }

  function recordLastSession(exam: string, section: string) {
    const session = { exam, section, updatedAt: new Date().toISOString() };
    setStudyState((prev) => ({ ...prev, lastSession: session }));
    if (authMode === "authenticated") {
      const gen = sessionGenRef.current;
      const seq = ++mutationSeqRef.current;
      void updateStudentSettingsApi({ last_session: session })
        .then((snap) => {
          if (gen === sessionGenRef.current && seq === mutationSeqRef.current) {
            applyServerSnapshot(snap);
          }
        })
        .catch(() => {});
    }
  }

  function exportBackup() {
    if (authMode !== "authenticated") return;
    const json = buildBackupJson(progress, studyState);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `manabi-prep-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    const gen = sessionGenRef.current;
    void updateStudentSettingsApi({ mark_backup: true })
      .then((snap) => {
        if (gen === sessionGenRef.current) applyServerSnapshot(snap);
      })
      .catch(() => {});
  }

  function importBackup() {
    // Registered student progress is authoritative in Neon PostgreSQL
  }

  function resetAllProgress() {
    const gen = sessionGenRef.current;
    mutationSeqRef.current++;
    setProgress({});
    setStudyState((prev) => ({
      ...DEFAULT_STUDY_STATE,
      profileName: prev.profileName,
      dailyTarget: prev.dailyTarget,
    }));
    if (authMode === "authenticated") {
      void resetStudentProgressApi()
        .then((snap) => {
          if (gen === sessionGenRef.current) applyServerSnapshot(snap);
        })
        .catch(() => {});
    }
  }

  return {
    authMode,
    isAuthenticated: authMode === "authenticated",
    user,
    guestConfirmed,
    progress,
    dailyActivity: studyState.dailyActivity,
    dailyTarget: studyState.dailyTarget,
    profileName:
      authMode === "authenticated"
        ? (user?.display_name ?? studyState.profileName ?? DEFAULT_GUEST_NAME)
        : DEFAULT_GUEST_NAME,
    examDates: studyState.examDates ?? DEFAULT_EXAM_DATES,
    lastBackupAt: studyState.lastBackupAt,
    lastSession: studyState.lastSession,
    bestStreakDays,
    summary,
    levelSnapshot,
    examBreakdowns,
    allSectionBreakdowns,
    weeklySeries,
    loginStudent,
    registerStudent,
    logoutStudent,
    continueAsGuest,
    refreshServerProgress,
    recordAnswer,
    updateDailyTarget,
    updateProfileName,
    updateExamDate,
    recordLastSession,
    exportBackup,
    importBackup,
    resetAllProgress,
  };
}
