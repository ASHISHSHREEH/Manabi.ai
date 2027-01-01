"use client";

import { useEffect, useRef, useState } from "react";
import { AuthModal, type AuthModalTab } from "@/components/auth/AuthModal";
import { LevelSwitcher } from "@/components/hub/LevelSwitcher";
import { QuestionBankView } from "@/components/hub/QuestionBankView";
import { StudyHub } from "@/components/hub/StudyHub";
import { MaintenanceNotice, SiteFooter } from "@/components/layout/SiteNotices";
import { MobileBottomNav, TopNav } from "@/components/layout/TopNav";
import { MockExamView } from "@/components/mock/MockExamView";
import { QuizRunner } from "@/components/quiz/QuizRunner";
import { SettingsView } from "@/components/settings/SettingsView";
import { StatsView } from "@/components/stats/StatsView";
import { ServerWakeNotice } from "@/components/ui/ServerWakeNotice";
import { useStudyState } from "@/hooks/useStudyState";
import { DEFAULT_PUBLIC_CONFIG } from "@/lib/contentApi";
import { I18nProvider } from "@/lib/i18n";
import { fetchPracticeSession, fetchQuestionIndex } from "@/lib/practiceApi";
import { resolveCountdown } from "@/lib/countdown";
import { usePublicConfig } from "@/lib/usePublicConfig";
import { landingLevel } from "@/lib/preferences";
import { loadPickedLevel, savePickedLevel } from "@/lib/storage";
import type { AppView, Question, QuestionMeta } from "@/types/question";

// Exam codes a landing level can resolve to (excludes "ALL", which is not a studied level).
const VALID_LEVELS = new Set(["JFT", "N1", "N2", "N3", "N4", "N5"]);

export default function QuizApp() {
  const config = usePublicConfig();
  const [activeView, setActiveView] = useState<AppView>("hub");
  const [selectedExam, setSelectedExam] = useState<string>("N4");
  // Remounts the mock lobby on each menu pick: it keeps its own exam choice once open.
  const [menuLevelPicks, setMenuLevelPicks] = useState(0);
  const [returnView, setReturnView] = useState<"hub" | "bank">("hub");
  const [quizSessionQuestions, setQuizSessionQuestions] = useState<Question[]>([]);
  const [sessionKey, setSessionKey] = useState(0);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<AuthModalTab>("login");
  // Content-free question index (id/exam/section) from the backend — drives coverage
  // and progress analytics without bundling any prompt or answer text client-side.
  const [questions, setQuestions] = useState<QuestionMeta[]>([]);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState("");
  // True while a timed mock attempt is in progress — hides the header and every menu, so
  // nothing distracts from the exam or leads out of it. MockRunner has its own Exit button.
  const [mockAttemptActive, setMockAttemptActive] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchQuestionIndex()
      .then((index) => {
        if (!cancelled) setQuestions(index);
      })
      .catch(() => {
        // Index is non-critical for first paint; stats simply show zero coverage.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (config.site_name === DEFAULT_PUBLIC_CONFIG.site_name) return;
    const title = `${config.site_name} — JFT & JLPT Exam Prep`;
    const apply = () => {
      if (document.title !== title) document.title = title;
    };
    apply();
    // Next.js can write its own title once more just after the page loads.
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [config.site_name]);

  const {
    isAuthenticated,
    guestConfirmed,
    sessionExpired,
    progress,
    dailyActivity,
    dailyTarget,
    profileName,
    examDates,
    targetExam,
    preferences,
    lastBackupAt,
    lastSession,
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
    resetAllProgress,
  } = useStudyState(questions, selectedExam);

  // One-time landing-level resolution. Opens the student on the level they're working
  // toward — the main level from their settings, else last-studied level, else their nearest upcoming exam date — falling back to
  // the "N4" default for brand-new students / guests. Ref-guarded so it runs once and
  // never overrides a manual LevelSwitcher choice (handleSelectExam flips the ref too).
  // It intentionally waits (doesn't mark done) until a real signal exists, so a logged-in
  // student's server data has time to arrive.
  const didInitLevelRef = useRef(false);
  // A reload stays on the level picked in this tab.
  useEffect(() => {
    const picked = loadPickedLevel();
    if (!picked || !(picked === "ALL" || VALID_LEVELS.has(picked))) return;
    didInitLevelRef.current = true;
    setSelectedExam(picked);
  }, []);
  useEffect(() => {
    if (didInitLevelRef.current) return;
    const cd = resolveCountdown(examDates, new Date());
    const resolved = landingLevel(
      {
        main: targetExam,
        lastStudied: lastSession?.exam,
        nextExam: cd.status === "upcoming" ? cd.exam : null,
      },
      VALID_LEVELS
    );
    if (resolved) {
      if (resolved !== selectedExam) setSelectedExam(resolved);
      didInitLevelRef.current = true;
    }
  }, [examDates, lastSession, selectedExam, targetExam]);

  // UI-facing level switch: records that the student chose manually so auto-init won't
  // later override them, then applies it.
  function handleSelectExam(level: string) {
    didInitLevelRef.current = true;
    savePickedLevel(level);
    setSelectedExam(level);
  }

  // Level picked in the phone menu, which opens from any screen. Practice in progress, Stats
  // and Settings don't follow the level, so those go Home, where the new level shows at the top.
  function handleSelectExamFromMenu(level: string) {
    handleSelectExam(level);
    setMenuLevelPicks((n) => n + 1);
    if (activeView !== "bank" && activeView !== "mock") setActiveView("hub");
    window.scrollTo({ top: 0 });
  }

  function openAuth(tab: AuthModalTab) {
    setAuthModalTab(tab);
    setAuthModalOpen(true);
  }

  // The server ended the session: ask for a new login instead of quietly not saving.
  useEffect(() => {
    if (!sessionExpired) return;
    setAuthModalTab("login");
    setAuthModalOpen(true);
  }, [sessionExpired]);

  function handleLogout() {
    void logoutStudent();
    // The next student in this tab starts on their own level.
    savePickedLevel(null);
    didInitLevelRef.current = false;
    setQuizSessionQuestions([]);
    setSessionKey((k) => k + 1);
    setActiveView("hub");
  }

  /**
   * Start a practice run. Prompts are fetched fresh from the backend per session
   * (answer-free, rate-limited) rather than filtered from a client bundle, so the
   * question bank is never bulk-exposed. `missedOnly` applies to signed-in students.
   */
  async function startBackendSession(opts: {
    exam: string;
    section: string;
    missedOnly: boolean;
    limit?: number;
    origin: "hub" | "bank";
  }) {
    if (launching) return;
    setLaunching(true);
    setLaunchError("");
    try {
      const { questions: cards } = await fetchPracticeSession({
        exam_code: opts.exam,
        section: opts.section,
        limit: opts.limit ?? preferences.session_size,
        missed_only: opts.missedOnly && isAuthenticated,
      });
      if (cards.length === 0) {
        setLaunchError("No questions are available for this selection yet.");
        return;
      }
      if (opts.section !== "ALL") {
        recordLastSession(opts.exam, opts.section);
      }
      setQuizSessionQuestions(cards);
      setSessionKey((k) => k + 1);
      setReturnView(opts.origin);
      setActiveView("quiz");
    } catch (err) {
      setLaunchError(err instanceof Error ? err.message : "Could not start practice.");
    } finally {
      setLaunching(false);
    }
  }

  function handleStartQuizFromHub(opts: {
    exam: string;
    section: string;
    missedOnly: boolean;
    limit?: number;
  }) {
    void startBackendSession({ ...opts, origin: "hub" });
  }

  function handleStartSmartSession() {
    void startBackendSession({
      exam: selectedExam,
      section: "ALL",
      missedOnly: true,
      origin: "hub",
    });
  }

  function handleOpenProfile() {
    setActiveView("settings");
    window.scrollTo({ top: 0 });
  }

  // Settings belong to an account: signing out, here or in another tab, leaves the page.
  useEffect(() => {
    if (activeView === "settings" && !isAuthenticated) setActiveView("hub");
  }, [activeView, isAuthenticated]);

  const wrongCount = questions.filter((q) => {
    if (selectedExam !== "ALL" && q.exam.toUpperCase() !== selectedExam.toUpperCase()) {
      return false;
    }
    const r = progress[q.id];
    return r && r.times_seen > 0 && !r.last_correct;
  }).length;

  const showLevelSwitcher = activeView === "bank";
  const inMockExam = activeView === "mock" && mockAttemptActive;

  return (
    <I18nProvider
      defaultLocale={config.default_language}
      accountLocale={preferences.language}
      onChooseLocale={(language) => {
        void saveSettings({ preferences: { language } }).catch(() => {});
      }}
    >
    <div
      data-furigana={preferences.furigana ? "on" : "off"}
      data-text-size={preferences.text_size}
      className="flex min-h-dvh w-full flex-col overflow-x-clip bg-slate-50">
      {/* Mid-quiz, phone screens are tight and the brand/nav bar is just noise — collapse
          it so the question gets the full viewport (QuizRunner has its own Back control).
          Restored at md+ where there's room. A live mock hides it on every screen size. */}
      <div
        className={
          inMockExam ? "hidden" : activeView === "quiz" ? "hidden md:contents" : "contents"
        }
      >
        <TopNav
          activeView={activeView}
          selectedExam={selectedExam}
          isAuthenticated={isAuthenticated}
          profileName={profileName}
          preferences={preferences}
          onSelectView={setActiveView}
          onSelectExam={handleSelectExamFromMenu}
          onStartPractice={handleStartSmartSession}
          onExportBackup={exportBackup}
          onOpenProfile={handleOpenProfile}
          onOpenAuth={openAuth}
          onLogout={handleLogout}
        />
      </div>

      {!inMockExam && activeView !== "quiz" && <MaintenanceNotice config={config} />}

      {showLevelSwitcher && (
        <LevelSwitcher
          questions={questions}
          selectedExam={selectedExam}
          onSelectExam={handleSelectExam}
        />
      )}

      <main
        className={`mx-auto w-full max-w-5xl flex-1 px-4 py-4 pb-8 md:px-6 md:py-8 md:pb-12 ${
          activeView === "quiz"
            ? "pt-[calc(1rem+env(safe-area-inset-top))] md:pt-8"
            : inMockExam
              ? "pt-0 md:pt-0"
              : ""
        }`}
      >
        {activeView === "hub" && (
          <StudyHub
            questions={questions}
            progress={progress}
            isAuthenticated={isAuthenticated}
            guestConfirmed={guestConfirmed}
            selectedExam={selectedExam}
            onSelectExam={handleSelectExam}
            snapshot={levelSnapshot}
            wrongCount={wrongCount}
            todayAnswered={summary.todayAnswered}
            dailyTarget={dailyTarget}
            streakDays={summary.streakDays}
            bestStreakDays={bestStreakDays}
            dailyActivity={dailyActivity}
            weeklySeries={weeklySeries}
            profileName={profileName}
            preferences={preferences}
            examDates={examDates}
            lastBackupAt={lastBackupAt}
            lastSession={lastSession}
            onOpenAuth={openAuth}
            onContinueAsGuest={continueAsGuest}
            onRecordFlashcardAnswer={recordAnswer}
            onUpdateProfileName={updateProfileName}
            onUpdateExamDate={updateExamDate}
            onExportBackup={exportBackup}
            onOpenSettings={handleOpenProfile}
            onStartSmartSession={handleStartSmartSession}
            onStartQuiz={handleStartQuizFromHub}
            onOpenBank={() => setActiveView("bank")}
            onOpenStats={() => setActiveView("stats")}
            onOpenMock={() => setActiveView("mock")}
          />
        )}

        {activeView === "hub" && <SiteFooter config={config} />}

        {activeView === "mock" && (
          <MockExamView
            key={menuLevelPicks}
            isAuthenticated={isAuthenticated}
            initialExamCode={selectedExam}
            onRefreshServerProgress={refreshServerProgress}
            onAttemptActiveChange={setMockAttemptActive}
            onOpenAuth={openAuth}
            onPracticeWeakestSection={(examCode, section) => {
              handleSelectExam(examCode);
              handleStartQuizFromHub({
                exam: examCode,
                section,
                missedOnly: false,
                limit: 10,
              });
            }}
          />
        )}

        {activeView === "bank" && (
          <QuestionBankView
            questions={questions}
            progress={progress}
            selectedExam={selectedExam}
            launching={launching}
            errorMessage={launchError}
            onStartPractice={(opts) =>
              void startBackendSession({
                exam: selectedExam,
                section: opts.section,
                missedOnly: opts.missedOnly,
                limit: opts.limit,
                origin: "bank",
              })
            }
          />
        )}

        {activeView === "quiz" && (
          <QuizRunner
            sourceQuestions={quizSessionQuestions}
            sessionKey={sessionKey}
            progress={progress}
            backLabel={
              returnView === "bank"
                ? "Back to Questions"
                : `Back to ${selectedExam === "ALL" ? "Study" : selectedExam} Hub`
            }
            onBack={() => setActiveView(returnView)}
            onRecordAnswer={recordAnswer}
          />
        )}

        {activeView === "stats" && (
          <StatsView
            isAuthenticated={isAuthenticated}
            totalQuestions={summary.totalQuestions}
            totalAttempts={summary.totalAttempts}
            uniqueSeen={summary.uniqueSeen}
            accuracyPct={summary.accuracyPct}
            streakDays={summary.streakDays}
            dailyTarget={dailyTarget}
            dailyActivity={dailyActivity}
            examDates={examDates}
            exams={examBreakdowns}
            sections={allSectionBreakdowns}
            weeklySeries={weeklySeries}
            onUpdateDailyTarget={updateDailyTarget}
            onUpdateExamDate={updateExamDate}
            onExportBackup={exportBackup}
            onOpenSettings={handleOpenProfile}
            onOpenAuth={openAuth}
          />
        )}

        {activeView === "settings" && isAuthenticated && (
          <SettingsView
            profileName={profileName}
            mainLevel={targetExam}
            dailyTarget={dailyTarget}
            examDates={examDates}
            preferences={preferences}
            onSave={saveSettings}
            examDatesWith={examDatesWith}
            onSelectExam={handleSelectExam}
            onExportBackup={exportBackup}
            onResetProgress={resetAllProgress}
            onLogout={handleLogout}
          />
        )}
      </main>

      {/* The sign-in window covers the page, so it shows its own copy. */}
      {!authModalOpen && (
        <ServerWakeNotice className="fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-md shadow-lg lg:bottom-6" />
      )}

      {authModalOpen && (
        <AuthModal
          key={`${authModalTab}-open`}
          open={authModalOpen}
          initialTab={authModalTab}
          notice={
            sessionExpired
              ? "Your session has ended. Log in again so your answers are saved."
              : undefined
          }
          onClose={() => setAuthModalOpen(false)}
          onContinueAsGuest={continueAsGuest}
          onLogin={loginStudent}
          onRegister={registerStudent}
        />
      )}

      {activeView !== "quiz" && !inMockExam && (
        <MobileBottomNav
          activeView={activeView}
          onSelectView={setActiveView}
          onStartPractice={handleStartSmartSession}
        />
      )}
    </div>
    </I18nProvider>
  );
}
