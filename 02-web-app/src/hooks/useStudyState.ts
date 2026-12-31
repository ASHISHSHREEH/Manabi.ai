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
  type StudentSettingsPatch,
} from "@/lib/authApi";
import { withDefaults } from "@/lib/preferences";
import { setSessionExpiredHandler, watchOtherTabs } from "@/lib/sessionEvents";
import {
  buildBackupJson,
  DEFAULT_EXAM_DATES,
  DEFAULT_GUEST_NAME,
  DEFAULT_STUDY_STATE,
  getLocalDateKey,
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
    targetExam: snap.target_exam ?? undefined,
    preferences: withDefaults(snap.preferences),
    lastBackupAt: snap.last_backup_at ?? undefined,
    lastSession: snap.last_session ?? undefined,
  };
}

function applySettings(state: UserStudyState, patch: StudentSettingsPatch): UserStudyState {
  return {
    ...state,
    profileName: patch.display_name ?? state.profileName,
    dailyTarget: patch.daily_target ?? state.dailyTarget,
    examDates: patch.exam_dates ?? state.examDates,
    targetExam: patch.target_exam ?? state.targetExam,
    lastSession: patch.last_session ?? state.lastSession,
    preferences: { ...state.preferences, ...patch.preferences },
  };
}

/** The settings `patch` is about to replace, to put them back if saving fails. */
function currentValues(state: UserStudyState, patch: StudentSettingsPatch): StudentSettingsPatch {
  return {
    display_name: patch.display_name && state.profileName,
    daily_target: patch.daily_target && state.dailyTarget,
    exam_dates: patch.exam_dates && (state.examDates ?? {}),
    target_exam: patch.target_exam && (state.targetExam ?? ""),
    preferences:
      patch.preferences &&
      Object.fromEntries(
        Object.keys(patch.preferences).map((key) => [
          key,
          state.preferences[key as keyof typeof state.preferences],
        ])
      ),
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
  const [sessionExpired, setSessionExpired] = useState(false);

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

  const showAsGuest = useCallback(() => {
    sessionGenRef.current++;
    mutationSeqRef.current++;
    setUser(null);
    setAuthMode("guest");
    setProgress({});
    setStudyState(DEFAULT_STUDY_STATE);
  }, []);

  // Ask the server who is signed in. Runs on mount and when another tab changes the account.
  const hydrateAccount = useCallback(async () => {
    const gen = ++sessionGenRef.current;
    const me = await fetchCurrentUser();
    if (gen !== sessionGenRef.current) return;
    if (!me.authenticated || !me.user) {
      showAsGuest();
      return;
    }
    mutationSeqRef.current++;
    setUser(me.user);
    setAuthMode("authenticated");
    setSessionExpired(false);
    // Keeps the authenticated user profile even if the snapshot fetch hiccups.
    await refreshServerProgress();
  }, [refreshServerProgress, showAsGuest]);

  useEffect(() => {
    void hydrateAccount();
    setSessionExpiredHandler(() => {
      showAsGuest();
      setSessionExpired(true);
    });
    const stopWatching = watchOtherTabs((token) => {
      // Clear first, so nothing from the old account is shown or saved under the new one.
      showAsGuest();
      if (token) void hydrateAccount();
    });
    return () => {
      sessionGenRef.current++;
      setSessionExpiredHandler(null);
      stopWatching();
    };
  }, [hydrateAccount, showAsGuest]);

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

  function enterAccount(nextUser: AuthUser) {
    sessionGenRef.current++;
    mutationSeqRef.current++;
    setUser(nextUser);
    setAuthMode("authenticated");
    setSessionExpired(false);
    // Drop guest answers; they are never saved to an account.
    setProgress({});
    setStudyState(DEFAULT_STUDY_STATE);
    // Loads in the background: the login has already worked, so don't keep the form waiting.
    void refreshServerProgress();
  }

  async function loginStudent(email: string, password: string) {
    const auth = await loginAccount({ email, password });
    enterAccount(auth.user);
  }

  async function registerStudent(email: string, password: string, displayName: string) {
    const auth = await registerAccount({
      email,
      password,
      display_name: displayName,
    });
    enterAccount(auth.user);
  }

  async function logoutStudent() {
    // Clears this device first; the server may need a minute to wake up.
    const done = logoutAccount();
    setGuestConfirmed(false);
    showAsGuest();
    await done;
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

  // One at a time, in order: a slow save must not put an older choice back on the screen.
  const settingsQueueRef = useRef<Promise<unknown>>(Promise.resolve());

  function showSettings(patch: StudentSettingsPatch) {
    setStudyState((prev) => applySettings(prev, patch));
    const name = patch.display_name;
    if (name) setUser((prev) => (prev ? { ...prev, display_name: name } : prev));
  }

  /**
   * Show the change at once, then save it to the account (guests keep it until they leave).
   * Rejects when saving failed, after putting the old values back.
   */
  function saveSettings(patch: StudentSettingsPatch): Promise<void> {
    const before = currentValues(
      { ...studyState, profileName: user?.display_name ?? studyState.profileName },
      patch
    );
    showSettings(patch);
    if (authMode !== "authenticated") return Promise.resolve();

    const gen = sessionGenRef.current;
    const seq = ++mutationSeqRef.current;
    const save = settingsQueueRef.current.then(async () => {
      // Signed out or switched account while waiting: this change was for someone else.
      if (gen !== sessionGenRef.current) return;
      try {
        const snap = await updateStudentSettingsApi(patch);
        if (gen === sessionGenRef.current && seq === mutationSeqRef.current) {
          applyServerSnapshot(snap);
        }
      } catch (err) {
        if (gen === sessionGenRef.current) showSettings(before);
        throw err;
      }
    });
    settingsQueueRef.current = save.catch(() => {});
    return save;
  }

  function updateDailyTarget(target: number) {
    void saveSettings({ daily_target: Math.max(5, Math.min(200, Math.round(target))) }).catch(() => {});
  }

  function updateProfileName(name: string) {
    const clean = name.trim();
    if (clean) void saveSettings({ display_name: clean }).catch(() => {});
  }

  function examDatesWith(exam: string, dateIso: string): Record<string, string> {
    const next = { ...(studyState.examDates ?? DEFAULT_EXAM_DATES) };
    if (dateIso.trim()) next[exam] = dateIso.trim();
    else delete next[exam];
    return next;
  }

  function updateExamDate(exam: string, dateIso: string) {
    void saveSettings({ exam_dates: examDatesWith(exam, dateIso) }).catch(() => {});
  }

  function recordLastSession(exam: string, section: string) {
    const session = { exam, section, updatedAt: new Date().toISOString() };
    void saveSettings({ last_session: session }).catch(() => {});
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

  /** Deletes the student's progress for good; the screen only clears once that has worked. */
  async function resetAllProgress(): Promise<void> {
    const gen = sessionGenRef.current;
    mutationSeqRef.current++;
    const snap = await resetStudentProgressApi();
    if (gen === sessionGenRef.current) applyServerSnapshot(snap);
  }

  return {
    authMode,
    isAuthenticated: authMode === "authenticated",
    user,
    guestConfirmed,
    sessionExpired,
    progress,
    dailyActivity: studyState.dailyActivity,
    dailyTarget: studyState.dailyTarget,
    profileName:
      authMode === "authenticated"
        ? (user?.display_name ?? studyState.profileName ?? DEFAULT_GUEST_NAME)
        : DEFAULT_GUEST_NAME,
    examDates: studyState.examDates ?? DEFAULT_EXAM_DATES,
    targetExam: studyState.targetExam,
    preferences: studyState.preferences,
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
    saveSettings,
    examDatesWith,
    updateDailyTarget,
    updateProfileName,
    updateExamDate,
    recordLastSession,
    exportBackup,
    importBackup,
    resetAllProgress,
  };
}
