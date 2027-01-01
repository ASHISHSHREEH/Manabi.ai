"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Layers,
  LogIn,
  Pencil,
  Play,
  RotateCw,
  ShieldAlert,
  UserPlus,
  X,
} from "lucide-react";
import { StudyCalendar } from "@/components/calendar/StudyCalendarLazy";
import { featureEnabled } from "@/lib/contentApi";
import { furiganaRuns } from "@/lib/furigana";
import { FuriganaText, renderFurigana } from "@/components/ui/FuriganaText";
import { resolveCountdown } from "@/lib/countdown";
import { useCollapsed } from "@/lib/useCollapsed";
import { usePublicConfig } from "@/lib/usePublicConfig";
import type { LevelSnapshot, SectionBreakdown, WeeklyDayPoint } from "@/lib/analytics";
import { useI18n } from "@/lib/i18n";
import { LEVEL_TABS } from "@/lib/levels";
import {
  hasSpokenOnlyChoices,
  hideListeningSpoilers,
  optionIdFor,
  splitListeningPrompt,
  stripChoiceLabel,
} from "@/lib/quiz";
import type { StudentPreferences } from "@/lib/preferences";
import { getScenePicture } from "@/lib/scenePictures";
import { Avatar } from "@/components/ui/Avatar";
import { QuestionAudio } from "@/components/ui/QuestionAudio";
import { ScenePicture } from "@/components/ui/ScenePicture";
import { getFlashcardTaskKey } from "@/lib/flashcards";
import { fetchPracticeSession, gradePracticeAnswer } from "@/lib/practiceApi";
import type {
  DailyActivityMap,
  LastPracticeSession,
  PracticeGrade,
  ProgressMap,
  Question,
  QuestionMeta,
} from "@/types/question";

interface StudyHubProps {
  questions: QuestionMeta[];
  progress: ProgressMap;
  isAuthenticated: boolean;
  guestConfirmed: boolean;
  selectedExam: string;
  onSelectExam: (exam: string) => void;
  snapshot: LevelSnapshot;
  wrongCount: number;
  todayAnswered: number;
  dailyTarget: number;
  streakDays: number;
  bestStreakDays: number;
  dailyActivity: DailyActivityMap;
  weeklySeries: WeeklyDayPoint[];
  profileName: string;
  preferences: StudentPreferences;
  examDates: Record<string, string>;
  lastBackupAt?: string;
  lastSession?: LastPracticeSession;
  onOpenAuth: (tab: "login" | "signup") => void;
  onContinueAsGuest: () => void;
  onRecordFlashcardAnswer: (
    questionId: string,
    isCorrect: boolean,
    selectedOptionId?: string | null
  ) => void;
  onUpdateProfileName: (name: string) => void;
  onUpdateExamDate: (exam: string, dateIso: string) => void;
  onExportBackup: () => void;
  onOpenSettings: () => void;
  onStartSmartSession: () => void;
  onStartQuiz: (opts: {
    exam: string;
    section: string;
    missedOnly: boolean;
    limit?: number;
  }) => void;
  onOpenBank: () => void;
  onOpenStats: () => void;
  onOpenMock: () => void;
}

const SECTION_LABELS: Record<string, { name: string; jp: string }> = {
  vocabulary: { name: "Vocabulary", jp: "文字・語彙" },
  grammar: { name: "Grammar", jp: "文法" },
  reading: { name: "Reading", jp: "読解" },
  listening: { name: "Listening", jp: "聴解" },
};

const EXAM_FULL_NAME: Record<string, string> = {
  ALL: "All Exams",
  JFT: "JFT-Basic",
  N4: "JLPT N4",
  N3: "JLPT N3",
  N2: "JLPT N2",
  N1: "JLPT N1",
};

const EXAM_SHORT_NAME: Record<string, string> = {
  ALL: "All",
  JFT: "JFT",
  N4: "N4",
  N3: "N3",
  N2: "N2",
  N1: "N1",
};

function formatDateHeader(date: Date, locale: string): string {
  const loc = locale === "ja" ? "ja-JP" : "en-US";
  const weekday = date.toLocaleDateString(loc, { weekday: "long" });
  const monthDay = date.toLocaleDateString(loc, { month: "long", day: "numeric" });
  return `${weekday} · ${monthDay}`;
}

function formatShortDate(dateIso: string): string {
  const parsed = new Date(`${dateIso}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateIso;
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatRelativeBackup(iso: string | undefined, now: Date): string {
  if (!iso) return "No backup yet";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "Backup saved";
  const diffDays = Math.floor((now.getTime() - dt.getTime()) / 86_400_000);
  if (diffDays <= 0) return "Last backup today";
  if (diffDays === 1) return "Last backup 1 day ago";
  return `Last backup ${diffDays} days ago`;
}

function renderFormattedPrompt(text: string, marked?: string | null) {
  const runs = furiganaRuns(text, marked);
  let pos = 0;
  return text.split(/(【[^】]+】)/g).map((part, idx) => {
    const start = pos;
    pos += part.length;
    if (part.startsWith("【") && part.endsWith("】")) {
      return (
        <mark
          key={idx}
          className="mx-1 rounded-md bg-amber-100 px-2 py-0.5 font-semibold text-slate-900 underline decoration-amber-400 decoration-2 underline-offset-4"
        >
          {renderFurigana(text, runs, start + 1, pos - 1)}
        </mark>
      );
    }
    return <span key={idx}>{renderFurigana(text, runs, start, pos)}</span>;
  });
}

export function StudyHub({
  questions,
  progress,
  isAuthenticated,
  guestConfirmed,
  selectedExam,
  onSelectExam,
  snapshot,
  wrongCount,
  todayAnswered,
  dailyTarget,
  streakDays,
  bestStreakDays,
  dailyActivity,
  weeklySeries,
  profileName,
  preferences,
  examDates,
  lastBackupAt,
  lastSession,
  onOpenAuth,
  onContinueAsGuest,
  onRecordFlashcardAnswer,
  onUpdateProfileName,
  onUpdateExamDate,
  onExportBackup,
  onOpenSettings,
  onStartSmartSession,
  onStartQuiz,
  onOpenBank,
  onOpenStats,
  onOpenMock,
}: StudyHubProps) {
  const { locale, t } = useI18n();
  const config = usePublicConfig();
  const showMock = featureEnabled(config, "mock_exams");
  const showFlashcards = featureEnabled(config, "flashcards");
  const showCalendar = featureEnabled(config, "study_calendar");
  const showBank = featureEnabled(config, "question_bank");
  const [mountedNow, setMountedNow] = useState<Date | null>(null);
  const [editingDate, setEditingDate] = useState(false);
  const [draftDate, setDraftDate] = useState("");
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(profileName);

  // Interactive quick flashcard state
  const [flashcardIdx, setFlashcardIdx] = useState(0);
  const [flashcardFlipped, setFlashcardFlipped] = useState(false);
  const [flashcardPickedIdx, setFlashcardPickedIdx] = useState<number | null>(null);
  // Backend answer key for the current flashcard — fetched only on reveal/pick.
  const [flashcardGrade, setFlashcardGrade] = useState<PracticeGrade | null>(null);

  useEffect(() => {
    setMountedNow(new Date());
  }, []);

  useEffect(() => {
    setDraftName(profileName);
  }, [profileName]);

  useEffect(() => {
    setFlashcardIdx(0);
    setFlashcardFlipped(false);
    setFlashcardPickedIdx(null);
  }, [selectedExam]);

  // Countdown is decoupled from the practice-level tab: it follows the student's nearest
  // UPCOMING exam date (Asia/Tokyo). The Edit control acts on that same exam; when none is
  // upcoming it falls back to the current level tab so "set a date" targets what they see.
  const countdown = mountedNow ? resolveCountdown(examDates, mountedNow) : null;
  const countdownExam =
    countdown?.status === "upcoming"
      ? countdown.exam
      : selectedExam === "ALL"
        ? "N2"
        : selectedExam;
  const countdownDateIso = examDates[countdownExam] ?? "";

  const examFullLabel = EXAM_FULL_NAME[selectedExam] ?? selectedExam;
  const examShortLabel = EXAM_SHORT_NAME[selectedExam] ?? selectedExam;
  const countdownExamFull = EXAM_FULL_NAME[countdownExam] ?? countdownExam;

  const secondaryTargets = useMemo(() => {
    const base = ["N2", "JFT", "N1"];
    const others = base.filter((e) => e !== selectedExam);
    return others.map((e) => (e === "JFT" ? "JFT-Basic" : e)).join(" / ");
  }, [selectedExam]);

  const seenPct =
    snapshot.total > 0 ? Math.round((snapshot.seen / snapshot.total) * 100) : 0;
  const dailyPct =
    dailyTarget > 0
      ? Math.min(100, Math.round((todayAnswered / dailyTarget) * 100))
      : 0;
  const dailyRemaining = Math.max(0, dailyTarget - todayAnswered);

  // Order sections weakest-first
  const orderedSections = useMemo(() => {
    return [...snapshot.sections].sort((a, b) => {
      const aEmpty = a.total === 0 ? 1 : 0;
      const bEmpty = b.total === 0 ? 1 : 0;
      if (aEmpty !== bEmpty) return aEmpty - bEmpty;

      const aAttempted = a.attempts > 0 ? 0 : 1;
      const bAttempted = b.attempts > 0 ? 0 : 1;
      if (aAttempted !== bAttempted) return aAttempted - bAttempted;

      if (a.attempts > 0 && b.attempts > 0 && a.accuracy !== b.accuracy) {
        return a.accuracy - b.accuracy;
      }
      return b.total - a.total;
    });
  }, [snapshot.sections]);

  const weakestSection: SectionBreakdown | undefined = useMemo(
    () => orderedSections.find((s) => s.total > 0),
    [orderedSections]
  );

  const continueTarget = useMemo(() => {
    if (lastSession) {
      const matchingSec = snapshot.sections.find(
        (s) => s.section === lastSession.section && s.total > 0
      );
      if (
        (lastSession.exam === selectedExam || selectedExam === "ALL") &&
        matchingSec
      ) {
        return {
          exam: lastSession.exam,
          section: lastSession.section,
          secData: matchingSec,
        };
      }
    }
    const fallback =
      snapshot.sections.find((s) => s.section === "grammar" && s.total > 0) ??
      snapshot.sections.find((s) => s.total > 0);
    return fallback
      ? { exam: selectedExam, section: fallback.section, secData: fallback }
      : null;
  }, [lastSession, selectedExam, snapshot.sections]);

  // Flashcard content (answer-free prompts) is fetched per session from the backend,
  // not bundled. Students get a missed-first batch; it's re-ordered client-side by
  // progress (due wrong -> unseen -> mastered) for the quick-review flow.
  const [flashcardCards, setFlashcardCards] = useState<Question[]>([]);
  useEffect(() => {
    let cancelled = false;
    const examCode = selectedExam === "ALL" ? "N4" : selectedExam;
    fetchPracticeSession({
      exam_code: examCode,
      section: "ALL",
      limit: 30,
      missed_only: isAuthenticated,
    })
      .then((res) => {
        if (!cancelled) setFlashcardCards(res.questions);
      })
      .catch(() => {
        if (!cancelled) setFlashcardCards([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedExam, isAuthenticated]);

  // Latest progress, kept in a ref so the deck ordering below does NOT list `progress` as a
  // dependency. Answering a card calls onRecordFlashcardAnswer, which updates `progress`; if
  // the deck re-sorted on that change, the active card (chosen by index) would jump to a
  // different question mid-answer and the revealed answer would vanish. The order is instead
  // frozen per fetched batch — weakest-first at the start of the session, then stable.
  const progressRef = useRef(progress);
  useEffect(() => {
    progressRef.current = progress;
  }, [progress]);

  const [flashcardDeck, setFlashcardDeck] = useState<Question[]>([]);
  useEffect(() => {
    const p = progressRef.current;
    const wrong = flashcardCards.filter((q) => {
      const r = p[q.id];
      return r && r.times_seen > 0 && !r.last_correct;
    });
    const unseen = flashcardCards.filter((q) => !p[q.id]?.times_seen);
    const mastered = flashcardCards.filter((q) => p[q.id]?.last_correct);
    setFlashcardDeck([...wrong, ...unseen, ...mastered]);
    // A fresh batch resets to the first (weakest) card with a clean, unflipped state.
    setFlashcardIdx(0);
    setFlashcardFlipped(false);
    setFlashcardPickedIdx(null);
    setFlashcardGrade(null);
  }, [flashcardCards]);

  const activeFlashcard =
    flashcardDeck.length > 0
      ? flashcardDeck[flashcardIdx % flashcardDeck.length]
      : undefined;

  // Listening cards whose choices are only read aloud: play the audio, and keep the
  // dialogue and choice text hidden until the card is answered or flipped.
  const flashcardIsSpoken =
    activeFlashcard !== undefined &&
    hasSpokenOnlyChoices(activeFlashcard.question, activeFlashcard.audio_url);
  const flashcardPicture = activeFlashcard
    ? getScenePicture(activeFlashcard.id, activeFlashcard.question)
    : null;
  const flashcardPrompt =
    flashcardPicture?.promptWithoutScene ?? activeFlashcard?.question ?? "";
  const hideFlashcardText =
    flashcardIsSpoken && !flashcardFlipped && flashcardPickedIdx === null;

  // Reset the fetched answer key whenever the active flashcard changes.
  useEffect(() => {
    setFlashcardGrade(null);
  }, [activeFlashcard?.id]);

  const activeFlashcardAnswer = useMemo(() => {
    if (!flashcardGrade) return "";
    const right = flashcardGrade.options.find((o) => o.is_correct);
    return right ? stripChoiceLabel(right.text) : "";
  }, [flashcardGrade]);

  // Collapsible flashcard section (keeps the hub short on mobile). The header shows how
  // many cards in the batch still need work (not-yet-mastered) so a collapsed section still
  // signals there's something to do.
  const [flashcardsOpen, toggleFlashcards] = useCollapsed("flashcards");
  const flashcardsDue = flashcardDeck.filter(
    (q) => !progress[q.id]?.last_correct,
  ).length;
  const [calendarOpen, toggleCalendar] = useCollapsed("calendar");

  const smartSessionSize = Math.min(preferences.session_size, Math.max(snapshot.total, 1));

  const examCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: questions.length };
    for (const q of questions) {
      counts[q.exam] = (counts[q.exam] ?? 0) + 1;
    }
    return counts;
  }, [questions]);

  const weeklyTotal = weeklySeries.reduce((s, d) => s + d.answered, 0);
  const maxChartVal = Math.max(
    dailyTarget,
    ...weeklySeries.map((d) => d.answered),
    5
  );
  const targetLineBottomPx = Math.round((dailyTarget / maxChartVal) * 96);

  function openDateEditor() {
    setDraftDate(countdownDateIso || "");
    setEditingDate(true);
  }

  function handleSaveDate() {
    onUpdateExamDate(countdownExam, draftDate);
    setEditingDate(false);
  }

  function handleSaveName() {
    onUpdateProfileName(draftName);
    setEditingName(false);
  }

  function advanceFlashcard() {
    setFlashcardFlipped(false);
    setFlashcardPickedIdx(null);
    setFlashcardGrade(null);
    setFlashcardIdx((i) => i + 1);
  }

  function handleRateFlashcard(isCorrect: boolean) {
    if (!activeFlashcard) return;
    onRecordFlashcardAnswer(activeFlashcard.id, isCorrect);
    advanceFlashcard();
  }

  async function handleSelectFlashcardOption(choiceIdx: number) {
    if (!activeFlashcard || flashcardPickedIdx !== null) return;
    const optionId = optionIdFor(activeFlashcard.id, choiceIdx);
    setFlashcardPickedIdx(choiceIdx);
    setFlashcardFlipped(true);
    try {
      const grade = await gradePracticeAnswer(activeFlashcard.id, optionId);
      setFlashcardGrade(grade);
      onRecordFlashcardAnswer(activeFlashcard.id, grade.is_correct, optionId);
    } catch {
      // Leave the card flipped; the learner can retry or skip on transient failures.
    }
  }

  // Reveal the answer without committing a pick (self-check "flip" affordance).
  async function handleToggleReveal() {
    const next = !flashcardFlipped;
    setFlashcardFlipped(next);
    if (next && activeFlashcard && !flashcardGrade) {
      try {
        setFlashcardGrade(await gradePracticeAnswer(activeFlashcard.id, null));
      } catch {
        // Keep the card flipped; answer text simply won't show on transient failure.
      }
    }
  }

  const weakName = weakestSection
    ? (SECTION_LABELS[weakestSection.section]?.name ?? weakestSection.section)
    : "Practice";

  const continueExamShort = continueTarget
    ? (EXAM_SHORT_NAME[continueTarget.exam] ?? continueTarget.exam)
    : examShortLabel;
  const continueSecName = continueTarget
    ? (SECTION_LABELS[continueTarget.section]?.name ?? continueTarget.section)
    : "Grammar";

  return (
    <div className="flex flex-col gap-5 md:gap-6">
      {/* 0. Guest Mode Banner */}
      {!isAuthenticated && (
        guestConfirmed ? (
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-2.5">
            <div className="flex items-center gap-2 text-xs text-amber-950">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              <span>
                <strong>Guest Mode:</strong> Temporary practice only — quiz answers &amp; results are not saved on refresh.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenAuth("login")}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <LogIn className="h-3 w-3" aria-hidden="true" />
                Log In
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth("signup")}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg bg-brand px-2.5 text-xs font-semibold text-white hover:bg-brand-strong"
              >
                <UserPlus className="h-3 w-3" aria-hidden="true" />
                Sign Up
              </button>
            </div>
          </section>
        ) : (
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs md:p-5">
            <div className="min-w-[200px] flex-1 space-y-1">
              {config.guest_access && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-2.5 py-0.5 text-[11px] font-semibold text-brand-strong">
                  Guest Mode · Open Question Bank
                </span>
              )}
              <h2 className="m-0 text-base font-semibold text-slate-900 md:text-lg">
                {config.texts["landing.hero.title"] ??
                  (config.guest_access
                    ? "Browse & practice freely, or sign in to track your progress"
                    : "Sign in to start practising")}
              </h2>
              <p className="m-0 whitespace-pre-line text-xs text-slate-600 md:text-sm">
                {config.texts["landing.hero.subtitle"] ??
                  (config.guest_access
                    ? `Guests can explore all ${questions.length} JFT-Basic & JLPT questions with feedback (in-memory only, not saved). Registered students save answers, mock exams & weak topics to their account.`
                    : "Your answers, mock exams and weak topics are saved to your account.")}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenAuth("login")}
                className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 md:h-10"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                Log In
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth("signup")}
                className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-xl bg-brand px-4 text-xs font-semibold text-white transition-colors hover:bg-brand-strong md:h-10"
              >
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                {config.texts["landing.cta.label"] ?? "Sign Up"}
              </button>
              {config.guest_access && (
                <button
                  type="button"
                  onClick={onContinueAsGuest}
                  className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 md:h-10"
                >
                  Continue as Guest
                </button>
              )}
            </div>
          </section>
        )
      )}

      {/* 1. Greeting + Navy-to-Brand Exam Countdown */}
      <section className="flex flex-wrap items-stretch gap-4 md:gap-5">
        <div className="flex min-w-0 flex-[999_1_420px] flex-col justify-center gap-1 md:gap-2">
          <div className="text-[11px] font-medium text-slate-500">
            {mountedNow ? formatDateHeader(mountedNow, locale) : examFullLabel}
          </div>
          <h1 className="m-0 text-[26px] leading-[1.2] font-semibold text-slate-900 md:text-[32px]">
            {t("hub.greeting")}, {profileName}
          </h1>
          <p className="m-0 text-sm text-slate-600 md:text-[15px]">
            {t("hub.mainTarget")}:{" "}
            <strong className="font-medium text-slate-900">{examFullLabel}</strong>
            {secondaryTargets && (
              <span className="hidden md:inline">
                {" "}
                · {t("hub.alsoPreparing")} {secondaryTargets}
              </span>
            )}
          </p>
        </div>

        <div
          className="flex flex-[1_1_340px] flex-col gap-2.5 rounded-2xl p-4 text-white shadow-sm md:gap-3 md:p-5"
          style={{
            background: "linear-gradient(135deg, var(--color-nav), var(--color-brand))",
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-white/85">
              {t("hub.examCountdown")}
            </span>
            <button
              type="button"
              onClick={() => (editingDate ? setEditingDate(false) : openDateEditor())}
              className="cursor-pointer text-[13px] text-white underline hover:text-white/90"
            >
              {editingDate ? t("common.cancel") : t("hub.editDate")}
            </button>
          </div>

          {editingDate ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white/15 p-2.5">
              <input
                type="date"
                value={draftDate}
                onChange={(e) => setDraftDate(e.target.value)}
                aria-label={`Target date for ${countdownExamFull}`}
                className="min-h-9 flex-1 rounded-lg bg-white px-2.5 py-1 text-sm font-medium text-slate-900"
              />
              <button
                type="button"
                onClick={handleSaveDate}
                className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-lg bg-white px-3 text-xs font-semibold text-brand-strong hover:bg-brand-soft"
              >
                <Check className="h-3.5 w-3.5" />
                {t("common.save")}
              </button>
              {countdownDateIso && (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateExamDate(countdownExam, "");
                    setEditingDate(false);
                  }}
                  className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-lg bg-white/20 px-2.5 text-xs font-semibold text-white hover:bg-white/30"
                >
                  <X className="h-3.5 w-3.5" />
                  {t("common.clear")}
                </button>
              )}
            </div>
          ) : countdown?.status === "upcoming" && countdown.daysLeft > 0 ? (
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-4xl leading-none font-semibold tabular-nums md:text-[40px]">
                {countdown.daysLeft}
              </span>
              <span className="text-sm text-white/85 md:text-[15px]">
                {t("hub.daysTo")} {countdownExamFull} · {formatShortDate(countdown.date)}
              </span>
            </div>
          ) : countdown?.status === "upcoming" ? (
            // Exam is today (0 days) — read as "today", never a negative/zero countdown.
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-semibold md:text-3xl">{countdownExamFull}</span>
              <span className="text-sm font-semibold text-white/85 md:text-[15px]">
                {t("hub.examToday")}
              </span>
            </div>
          ) : (
            // past = a date was set but it's behind us; none = no date at all.
            <div className="flex items-center gap-2">
              <CalendarDays className="h-5 w-5 shrink-0 text-white/80" aria-hidden="true" />
              <span className="text-sm text-white/85 md:text-[15px]">
                {countdown?.status === "past"
                  ? t("hub.setNextExamDate")
                  : `${t("hub.setTargetDate")} ${countdownExamFull}`}
              </span>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between text-[13px] text-white/85">
              <span>
                {examShortLabel} {t("hub.questionsSeen")}
              </span>
              <span className="font-semibold text-white tabular-nums">
                {snapshot.seen}/{snapshot.total}
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-white/20">
              <div
                className="h-2.5 rounded-full bg-white"
                style={{ width: `${seenPct}%` }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* 2. Today's plan */}
      <section
        aria-labelledby="today-plan-heading"
        className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs md:gap-3.5 md:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2
              id="today-plan-heading"
              className="m-0 text-[17px] font-semibold text-slate-900 md:text-lg"
            >
              {t("hub.todaysPlan")}
            </h2>
            <p className="mt-1 hidden text-[13px] text-slate-500 md:block">
              {t("hub.todaysPlan.sub")}
            </p>
          </div>

          <button
            type="button"
            onClick={onStartSmartSession}
            disabled={snapshot.total === 0}
            className="hidden h-12 cursor-pointer items-center gap-2 rounded-xl bg-brand px-5 text-[15px] font-semibold text-white transition-colors hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-50 md:inline-flex"
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            {t("hub.startSession")} · {smartSessionSize} {t(smartSessionSize === 1 ? "hub.questionUnit" : "hub.questionsUnit")}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {/* Step 1: Review */}
          <button
            type="button"
            onClick={() =>
              onStartQuiz({
                exam: selectedExam,
                section: "ALL",
                missedOnly: true,
              })
            }
            disabled={snapshot.total === 0}
            className="flex min-h-[56px] cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-left transition-colors hover:border-brand/40 hover:bg-brand-soft/60 disabled:cursor-not-allowed disabled:opacity-50 md:flex-col md:items-start md:justify-between md:gap-1.5 md:p-3.5"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[13px] font-semibold text-brand-strong md:hidden">
              1
            </span>
            <span className="hidden text-[11px] font-medium text-slate-500 md:block">
              1 · {t(wrongCount > 0 ? "hub.step.review" : "hub.step.new")}
            </span>

            <div className="flex min-w-0 flex-1 flex-col gap-0.5 md:w-full">
              <span className="text-[15px] font-semibold text-slate-900">
                {wrongCount > 0
                  ? `${wrongCount} question${wrongCount === 1 ? "" : "s"} due`
                  : `${Math.min(preferences.session_size, snapshot.missedOrUnseen)} new questions`}
              </span>
              <span className="text-[13px] text-slate-600">
                {wrongCount > 0
                  ? "Ones you got wrong, coming back on schedule"
                  : `Fresh ${examShortLabel} items ready to drill`}
              </span>
            </div>

            <ArrowRight
              className="h-4 w-4 shrink-0 text-slate-500 md:hidden"
              aria-hidden="true"
            />
            <span className="mt-1 hidden text-[13px] font-semibold text-brand-strong md:inline">
              {wrongCount > 0 ? t("hub.reviewNow") : t("hub.startDrill")} →
            </span>
          </button>

          {/* Step 2: Continue */}
          <button
            type="button"
            disabled={!continueTarget}
            onClick={() => {
              if (!continueTarget) return;
              onStartQuiz({
                exam: continueTarget.exam,
                section: continueTarget.section,
                missedOnly: false,
              });
            }}
            className="flex min-h-[56px] cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-left transition-colors hover:border-brand/40 hover:bg-brand-soft/60 disabled:cursor-not-allowed disabled:opacity-50 md:flex-col md:items-start md:justify-between md:gap-1.5 md:p-3.5"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[13px] font-semibold text-brand-strong md:hidden">
              2
            </span>
            <span className="hidden text-[11px] font-medium text-slate-500 md:block">
              2 · {t("hub.step.continue")}
            </span>

            <div className="flex min-w-0 flex-1 flex-col gap-0.5 md:w-full">
              <span className="text-[15px] font-semibold text-slate-900">
                {continueExamShort} {continueSecName}
              </span>
              <span className="text-[13px] text-slate-600">
                {continueTarget
                  ? continueTarget.secData.seen > 0
                    ? `Progress at ${continueTarget.secData.seen}/${continueTarget.secData.total} seen`
                    : `${continueTarget.secData.total} questions ready`
                  : "No questions available"}
              </span>
            </div>

            <ArrowRight
              className="h-4 w-4 shrink-0 text-slate-500 md:hidden"
              aria-hidden="true"
            />
            <span className="mt-1 hidden text-[13px] font-semibold text-brand-strong md:inline">
              {t("common.resume")} →
            </span>
          </button>

          {/* Step 3: Strengthen */}
          <button
            type="button"
            disabled={!weakestSection}
            onClick={() => {
              if (!weakestSection) return;
              onStartQuiz({
                exam: selectedExam,
                section: weakestSection.section,
                missedOnly: true,
                limit: 5,
              });
            }}
            className="flex min-h-[56px] cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-left transition-colors hover:border-brand/40 hover:bg-brand-soft/60 disabled:cursor-not-allowed disabled:opacity-50 md:flex-col md:items-start md:justify-between md:gap-1.5 md:p-3.5"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[13px] font-semibold text-brand-strong md:hidden">
              3
            </span>
            <span className="hidden text-[11px] font-medium text-slate-500 md:block">
              3 · {t("hub.step.strengthen")}
            </span>

            <div className="flex min-w-0 flex-1 flex-col gap-0.5 md:w-full">
              <span className="text-[15px] font-semibold text-slate-900">
                {examShortLabel} {weakName}
              </span>
              <span className="text-[13px] text-slate-600">
                {weakestSection && weakestSection.attempts > 0
                  ? `Lowest accuracy: ${weakestSection.accuracy}%`
                  : weakestSection
                    ? `${weakestSection.total} questions to practice`
                    : "All sections empty"}
              </span>
            </div>

            <ArrowRight
              className="h-4 w-4 shrink-0 text-slate-500 md:hidden"
              aria-hidden="true"
            />
            <span className="mt-1 hidden text-[13px] font-semibold text-brand-strong md:inline">
              {t("hub.practice5")} →
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={onStartSmartSession}
          disabled={snapshot.total === 0}
          className="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-xl bg-brand text-[15px] font-semibold text-white transition-colors hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-50 md:hidden"
        >
          <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
          {t("hub.startSession")} · {smartSessionSize} {t(smartSessionSize === 1 ? "hub.questionUnit" : "hub.questionsUnit")}
        </button>
      </section>

      {/* 3. Today's numbers (4 KPI cards) */}
      <section
        aria-label={t("hub.todaysNumbers")}
        className="grid grid-cols-2 gap-3 md:grid-cols-4"
      >
        <div className="flex flex-col gap-1.5 rounded-2xl border border-slate-200 bg-white p-3.5">
          <span className="text-[13px] font-semibold text-slate-500">
            {t("hub.kpi.dailyGoal")}
          </span>
          <span className="text-[22px] leading-[1.1] font-semibold text-slate-900 tabular-nums md:text-[26px]">
            {todayAnswered}/{dailyTarget}
          </span>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-1.5 rounded-full bg-brand"
              style={{ width: `${dailyPct}%` }}
            />
          </div>
          <span className="text-xs text-slate-500">
            {dailyRemaining > 0
              ? `${dailyRemaining} ${t("hub.kpi.moreToday")}`
              : t("hub.kpi.goalDone")}
          </span>
        </div>

        <div className="flex flex-col gap-1.5 rounded-2xl border border-slate-200 bg-white p-3.5">
          <span className="text-[13px] font-semibold text-slate-500">
            {t("hub.kpi.streak")}
          </span>
          <span className="text-[22px] leading-[1.1] font-semibold text-slate-900 tabular-nums md:text-[26px]">
            {streakDays}d
          </span>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-1.5 rounded-full bg-orange-600"
              style={{ width: streakDays > 0 ? "100%" : "0%" }}
            />
          </div>
          <span className="text-xs text-slate-500">
            {t("hub.kpi.best")}: {bestStreakDays}d
          </span>
        </div>

        <div className="flex flex-col gap-1.5 rounded-2xl border border-slate-200 bg-white p-3.5">
          <span className="text-[13px] font-semibold text-slate-500">
            {t("hub.kpi.accuracy")} · {examShortLabel}
          </span>
          <span className="text-[22px] leading-[1.1] font-semibold text-slate-900 tabular-nums md:text-[26px]">
            {snapshot.attempts > 0 ? `${snapshot.accuracyPct}%` : "—"}
          </span>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-1.5 rounded-full bg-brand"
              style={{
                width: `${snapshot.attempts > 0 ? snapshot.accuracyPct : 0}%`,
              }}
            />
          </div>
          <span className="text-xs text-slate-500">
            {snapshot.correct}/{snapshot.attempts} {t("hub.kpi.answers")}
          </span>
        </div>

        <div className="flex flex-col gap-1.5 rounded-2xl border border-slate-200 bg-white p-3.5">
          <span className="text-[13px] font-semibold text-slate-500">
            {t("hub.kpi.seen")} · {examShortLabel}
          </span>
          <span className="text-[22px] leading-[1.1] font-semibold text-slate-900 tabular-nums md:text-[26px]">
            {snapshot.seen}/{snapshot.total}
          </span>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-1.5 rounded-full bg-brand"
              style={{ width: `${seenPct}%` }}
            />
          </div>
          <span className="text-xs text-slate-500">
            {Math.max(0, snapshot.total - snapshot.seen)} {t("hub.kpi.neverSeen")}
          </span>
        </div>
      </section>

      {/* 4. Last 7 days Chart + Weak areas */}
      <section className="flex flex-wrap items-start gap-4 md:gap-5">
        <div className="flex min-w-0 flex-[3_1_420px] flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 md:gap-4 md:p-5">
          <div className="flex items-baseline justify-between gap-2">
            <button
              type="button"
              onClick={onOpenStats}
              className="m-0 cursor-pointer text-left text-[17px] font-semibold text-slate-900 hover:text-brand-strong md:text-lg"
            >
              {t("hub.last7days")}
            </button>
            <span className="text-xs text-slate-500 md:text-[13px]">
              <span className="hidden md:inline">
                {weeklyTotal} {t(weeklyTotal === 1 ? "hub.questionUnit" : "hub.questionsUnit")} ·{" "}
              </span>
              {dailyTarget} {t("hub.targetPerDay")}
            </span>
          </div>

          <div
            role="img"
            aria-label={`Last 7 days activity: ${weeklySeries
              .map((d) => `${d.dayLabel} ${d.answered}`)
              .join(", ")}`}
            className="relative flex h-[120px] items-end gap-2 border-b border-slate-200 pt-5 md:h-[140px] md:gap-3.5"
          >
            <div
              className="pointer-events-none absolute right-0 left-0 border-t border-dashed border-slate-400"
              style={{ bottom: `${targetLineBottomPx}px` }}
            />
            <span
              className="pointer-events-none absolute right-0 text-xs font-medium text-slate-500"
              style={{ bottom: `${targetLineBottomPx + 4}px` }}
            >
              {dailyTarget}
            </span>

            {weeklySeries.map((day, idx) => {
              const isToday = idx === weeklySeries.length - 1;
              const barPx =
                day.answered > 0
                  ? Math.max(Math.round((day.answered / maxChartVal) * 96), 4)
                  : 2;
              const barColor =
                day.answered === 0
                  ? "bg-slate-200"
                  : isToday
                    ? "bg-brand-strong"
                    : "bg-slate-300";
              return (
                <div
                  key={day.dateKey}
                  className="flex flex-1 flex-col items-center gap-1"
                  title={`${day.dayLabel} (${day.dateKey}): ${day.answered} answered, ${day.correct} correct`}
                >
                  <span className="text-xs text-slate-600 tabular-nums">
                    {day.answered === 0 ? "—" : day.answered}
                  </span>
                  <div
                    className={`w-full max-w-[40px] rounded-t-md ${barColor}`}
                    style={{ height: `${barPx}px` }}
                  />
                </div>
              );
            })}
          </div>

          <div className="flex gap-2 md:gap-3.5">
            {weeklySeries.map((day) => (
              <span
                key={day.dateKey}
                className="flex-1 text-center text-xs text-slate-500"
              >
                <span className="md:hidden">{day.dayLabel.slice(0, 1)}</span>
                <span className="hidden md:inline">{day.dayLabel}</span>
              </span>
            ))}
          </div>
        </div>

        {/* Right: Weak areas */}
        <div className="flex min-w-0 flex-[2_1_300px] flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 md:gap-3.5 md:p-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="m-0 text-[17px] font-semibold text-slate-900 md:text-lg">
              {t("hub.weakAreas")} · {examShortLabel}
            </h2>
            <span className="text-[13px] text-slate-500">{t("hub.accuracyLabel")}</span>
          </div>

          <div className="flex flex-col gap-3">
            {orderedSections.map((sec, idx) => {
              const label = SECTION_LABELS[sec.section] ?? {
                name: sec.section,
                jp: "",
              };
              const isEmpty = sec.total === 0;
              const isWeakestAttempted = idx === 0 && sec.attempts > 0;
              const pct = sec.attempts > 0 ? sec.accuracy : 0;

              let note = "No questions yet";
              if (!isEmpty && sec.attempts === 0) {
                note = `Not practiced yet · ${sec.total} Qs`;
              } else if (sec.attempts > 0) {
                note = `${sec.correct}/${sec.attempts} right${
                  isWeakestAttempted ? " · weakest" : ""
                }`;
              }

              return (
                <div
                  key={sec.section}
                  className={`flex flex-col gap-1.5 ${isEmpty ? "opacity-50" : ""}`}
                >
                  <div className="flex justify-between text-sm">
                    <span className="font-semibold text-slate-900">
                      {label.name}{" "}
                      <span className="jp-text font-normal text-slate-500">
                        {label.jp}
                      </span>
                    </span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {sec.attempts > 0 ? `${sec.accuracy}%` : "—"}
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-1.5 rounded-full bg-brand"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="text-xs text-slate-500">{note}</span>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            disabled={!weakestSection}
            onClick={() => {
              if (!weakestSection) return;
              onStartQuiz({
                exam: selectedExam,
                section: weakestSection.section,
                missedOnly: false,
              });
            }}
            className="mt-auto inline-flex h-11 cursor-pointer items-center justify-center rounded-xl bg-brand-soft px-4 text-sm font-semibold text-brand-strong transition-colors hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t("hub.practiceWeakest")} · {weakName}
          </button>
        </div>
      </section>

      {/* 4b. Interactive Flashcard Quick Review */}
      {showFlashcards && activeFlashcard && (
        <section
          aria-labelledby="flashcard-review-heading"
          className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs md:gap-4 md:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={toggleFlashcards}
              aria-expanded={flashcardsOpen}
              className="flex flex-1 cursor-pointer items-start gap-2 text-left"
            >
              <ChevronDown
                className={`mt-0.5 h-5 w-5 shrink-0 text-slate-400 transition-transform ${
                  flashcardsOpen ? "" : "-rotate-90"
                }`}
                aria-hidden="true"
              />
              <span>
                <span className="flex flex-wrap items-center gap-2">
                  <Layers className="h-4 w-4 text-brand" aria-hidden="true" />
                  <span
                    id="flashcard-review-heading"
                    className="text-[17px] font-semibold text-slate-900 md:text-lg"
                  >
                    {t("hub.flashcard.title")}
                  </span>
                  {flashcardsDue > 0 && (
                    <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                      {flashcardsDue} {t("hub.flashcard.dueBadge")}
                    </span>
                  )}
                </span>
                <span className="mt-0.5 block text-xs text-slate-500">
                  {t("hub.flashcard.sub")}
                </span>
              </span>
            </button>

            {flashcardsOpen && (
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                  {activeFlashcard.exam} · {activeFlashcard.section}
                </span>
                <span
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    progress[activeFlashcard.id] && !progress[activeFlashcard.id].last_correct
                      ? "bg-rose-50 text-rose-700"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {progress[activeFlashcard.id] && !progress[activeFlashcard.id].last_correct
                    ? t("hub.flashcard.dueBadge")
                    : t("hub.flashcard.newBadge")}
                </span>
              </div>
            )}
          </div>

          {flashcardsOpen && (
            <>
          {locale === "ne" && (
            <p className="rounded-xl bg-slate-50 px-3 py-1.5 text-xs text-slate-600">
              {t("hub.flashcard.neNote")}
            </p>
          )}

          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 md:p-5">
            <p className="m-0 text-xs font-medium text-brand-strong">
              {t(getFlashcardTaskKey(activeFlashcard))}
            </p>

            {flashcardIsSpoken && <QuestionAudio src={activeFlashcard.audio_url} />}
            <ScenePicture picture={flashcardPicture} />

            <p className="jp-text m-0 whitespace-pre-line text-lg font-medium text-slate-900 md:text-xl">
              {renderFormattedPrompt(
                hideFlashcardText
                  ? hideListeningSpoilers(splitListeningPrompt(flashcardPrompt).visible)
                  : flashcardPrompt,
                activeFlashcard.question_furigana
              )}
            </p>

            {/* Quick self-check options directly on the flashcard */}
            <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
              {activeFlashcard.choices.map((rawChoice, cIdx) => {
                const label = stripChoiceLabel(rawChoice);
                const optionId = optionIdFor(activeFlashcard.id, cIdx);
                const isCorrect =
                  flashcardGrade?.options.find((o) => o.id === optionId)?.is_correct ?? false;
                const isPicked = flashcardPickedIdx === cIdx;
                const revealed = flashcardFlipped || flashcardPickedIdx !== null;

                let btnStyle =
                  "border-slate-200 bg-white text-slate-800 hover:border-brand hover:bg-brand-soft/40";
                if (revealed) {
                  if (isCorrect) {
                    btnStyle = "border-emerald-500 bg-emerald-50 text-emerald-950";
                  } else if (isPicked) {
                    btnStyle = "border-rose-500 bg-rose-50 text-rose-950";
                  } else {
                    btnStyle = "border-slate-200 bg-white/70 text-slate-400";
                  }
                }

                return (
                  <button
                    key={`${activeFlashcard.id}-opt-${cIdx}`}
                    type="button"
                    disabled={flashcardPickedIdx !== null}
                    aria-label={hideFlashcardText ? `Choice ${cIdx + 1}` : undefined}
                    onClick={() => handleSelectFlashcardOption(cIdx)}
                    className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-sm font-medium transition-colors disabled:cursor-default ${btnStyle}`}
                  >
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-current text-[11px] font-semibold opacity-75">
                      {cIdx + 1}
                    </span>
                    {!hideFlashcardText && (
                      <span className="jp-text">
                        <FuriganaText
                          text={label}
                          marked={activeFlashcard.choices_furigana?.[cIdx]}
                        />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {flashcardFlipped && (
              <div className="mt-3 space-y-2 border-t border-slate-200 pt-3">
                <div className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-sm font-semibold text-emerald-900">
                  <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  <span className="jp-text">{activeFlashcardAnswer}</span>
                </div>
                {flashcardGrade?.explanation && (
                  <p className="jp-text m-0 text-sm text-slate-700">
                    {flashcardGrade.explanation}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleToggleReveal()}
                className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-nav px-4 text-xs font-semibold text-white transition-colors hover:bg-nav-soft"
              >
                {flashcardFlipped ? (
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {flashcardFlipped ? t("hub.flashcard.hide") : t("hub.flashcard.flip")}
              </button>

              {flashcardFlipped && flashcardPickedIdx === null && (
                <>
                  <button
                    type="button"
                    onClick={() => handleRateFlashcard(false)}
                    className="inline-flex h-10 cursor-pointer items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    {t("hub.flashcard.stillLearning")}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRateFlashcard(true)}
                    className="inline-flex h-10 cursor-pointer items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("hub.flashcard.gotIt")}
                  </button>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={advanceFlashcard}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
              {t("hub.flashcard.next")}
            </button>
          </div>
            </>
          )}
        </section>
      )}

      {/* 4c. Study & Exam Calendar */}
      {showCalendar && (
        <StudyCalendar
          dailyActivity={dailyActivity}
          dailyTarget={dailyTarget}
          examDates={examDates}
          selectedExam={selectedExam}
          onUpdateExamDate={onUpdateExamDate}
          open={calendarOpen}
          onToggle={toggleCalendar}
        />
      )}

      {/* 5. Quick practice */}
      <section
        aria-labelledby="quick-practice-heading"
        className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 md:gap-3.5 md:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="quick-practice-heading"
            className="m-0 text-[17px] font-semibold text-slate-900 md:text-lg"
          >
            {t("hub.quickPractice")}
          </h2>
          <div className="flex items-center gap-3">
            {showMock && (
              <button
                type="button"
                onClick={onOpenMock}
                className="inline-flex min-h-11 cursor-pointer items-center rounded-full bg-brand-soft px-3.5 text-xs font-semibold text-brand-strong hover:bg-indigo-100 sm:min-h-0 sm:px-3 sm:py-1"
              >
                {t("hub.timedMock")} →
              </button>
            )}
            {showBank && (
              <button
                type="button"
                onClick={onOpenBank}
                className="inline-flex min-h-11 cursor-pointer items-center text-xs font-semibold text-slate-600 hover:text-brand-strong hover:underline sm:min-h-0"
              >
                {t("hub.browseBank")} ({snapshot.total})
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {LEVEL_TABS.map((lvl) => {
            const count = examCounts[lvl.id] ?? 0;
            const active = selectedExam === lvl.id;
            return (
              <button
                key={lvl.id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectExam(lvl.id)}
                className={`inline-flex h-11 min-w-[52px] cursor-pointer items-center justify-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition-colors md:px-4 ${
                  active
                    ? "border-brand bg-brand text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <span className="md:hidden">{lvl.shortLabel}</span>
                <span className="hidden md:inline">{lvl.label}</span>
                <span
                  className={`hidden text-[13px] font-normal md:inline ${
                    active ? "text-white/90" : "text-slate-500"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
          {snapshot.sections.map((sec) => {
            const label = SECTION_LABELS[sec.section] ?? {
              name: sec.section,
              jp: "",
            };
            const isEmpty = sec.total === 0;
            return (
              <button
                key={sec.section}
                type="button"
                disabled={isEmpty}
                onClick={() =>
                  onStartQuiz({
                    exam: selectedExam,
                    section: sec.section,
                    missedOnly: false,
                  })
                }
                className={`flex min-h-[64px] flex-col items-start justify-center gap-0.5 rounded-xl border px-3 py-2 text-left transition-colors md:px-3.5 ${
                  isEmpty
                    ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-500"
                    : "cursor-pointer border-slate-300 bg-white text-slate-900 hover:border-brand hover:bg-brand-soft/50"
                }`}
              >
                <span className="text-sm font-semibold">{label.name}</span>
                <span className="jp-text text-xs text-slate-500">
                  {isEmpty ? `Empty · ${label.jp}` : `${sec.total} · ${label.jp}`}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 6. Profile & device backup */}
      <section
        id="profile"
        aria-labelledby="profile-heading"
        className="flex flex-wrap items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 md:gap-5 md:p-5"
      >
        <div className="flex flex-[1_1_220px] items-center gap-3.5">
          <Avatar
            name={profileName}
            color={preferences.avatar_color}
            icon={preferences.avatar_icon}
            className="h-12 w-12 text-xl"
          />
          <div className="min-w-0">
            {editingName ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  maxLength={32}
                  aria-label="Profile name"
                  className="h-8 w-36 rounded-lg border border-slate-300 px-2 text-sm font-semibold text-slate-900"
                />
                <button
                  type="button"
                  onClick={handleSaveName}
                  className="inline-flex h-8 cursor-pointer items-center rounded-lg bg-brand px-2.5 text-xs font-semibold text-white"
                >
                  {t("common.save")}
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <h2
                  id="profile-heading"
                  className="m-0 text-base font-semibold text-slate-900"
                >
                  {profileName}
                </h2>
                {isAuthenticated && (
                  <button
                    type="button"
                    onClick={() => setEditingName(true)}
                    aria-label="Edit display name"
                    className="cursor-pointer rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={onOpenStats}
              className="cursor-pointer text-left text-[13px] text-slate-500 hover:text-brand-strong"
            >
              {isAuthenticated
                ? `${t("hub.profile.targetPrefix")} ${dailyTarget} · saved to your account`
                : "Temporary Guest Session · Not saved"}
            </button>
          </div>
        </div>

        <div className="flex flex-[2_1_360px] flex-wrap gap-2">
          {[
            { id: "N2", label: "N2" },
            { id: "JFT", label: "JFT-Basic" },
            { id: "N1", label: "N1" },
          ].map((ex) => {
            const dateVal = examDates[ex.id];
            return (
              <button
                key={ex.id}
                type="button"
                onClick={() => {
                  onSelectExam(ex.id);
                  setDraftDate(dateVal || "");
                  setEditingDate(true);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className={`cursor-pointer rounded-full px-3 py-1.5 text-[13px] transition-colors hover:bg-slate-200 ${
                  dateVal
                    ? "bg-slate-100 font-medium text-slate-800"
                    : "bg-slate-100 text-slate-500"
                }`}
              >
                {ex.label} · {dateVal ? formatShortDate(dateVal) : t("hub.profile.noDate")}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3">
          {isAuthenticated ? (
            <>
              <span className="text-[13px] text-slate-500">
                {mountedNow ? formatRelativeBackup(lastBackupAt, mountedNow) : "Account backup"}
              </span>
              <button
                type="button"
                onClick={onExportBackup}
                className="h-11 cursor-pointer rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-50"
              >
                {t("common.export")}
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                className="h-11 cursor-pointer rounded-xl bg-brand px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-strong"
              >
                {t("settings.open")}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => onOpenAuth("signup")}
              className="h-11 cursor-pointer rounded-xl bg-brand px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-strong"
            >
              Sign Up to Save
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
