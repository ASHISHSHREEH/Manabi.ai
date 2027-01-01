"use client";

/*
 * Lightweight, dependency-free i18n for UI chrome (nav, buttons, labels, headings).
 *
 * - English (`en`), Japanese (`ja`), and Nepali (`ne`) chrome dictionaries are complete.
 * - Any missing key falls back cleanly to English via `translate()`.
 * - Question stems and explanations are rendered in their authored Japanese/English text
 *   with a clear language badge where Nepali translations are not yet authored.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { settingsEn, settingsJa, settingsNe } from "@/lib/i18nSettings";

export type Locale = "en" | "ja" | "ne";

const LOCALE_KEY = "manabi-locale-v1";

/** Ordered list for the switcher. `native` is the short label shown in the nav. */
export const LOCALES: { code: Locale; label: string; native: string }[] = [
  { code: "en", label: "English", native: "EN" },
  { code: "ja", label: "日本語", native: "日本語" },
  { code: "ne", label: "नेपाली", native: "ने" },
];

/** English is the source of truth: its keys define the full translation surface. */
const en = {
  "nav.home": "Home",
  "nav.mock": "Mock Exam",
  "nav.mock.short": "Mock",
  "nav.quiz": "Practice",
  "nav.bank": "Questions",
  "nav.stats": "Stats",
  "nav.language": "Language",
  "help.contact": "Need help? Contact:",
  "maintenance.title": "We are working on the website",
  "nav.menu": "Menu",
  "nav.account": "Account",
  "nav.level": "Exam level",
  "action.login": "Log In",
  "action.signup": "Sign Up",
  "action.logout": "Log Out",
  "notif.title": "Notifications",
  "notif.new": "new",
  "notif.empty": "No notifications yet",
  "notif.back": "All notifications",
  "notif.close": "Close",
  "action.export": "Export backup",
  "action.profile": "Profile",

  // Shared actions
  "common.save": "Save",
  "common.cancel": "Cancel",
  "common.clear": "Clear",
  "common.export": "Export",
  "common.resume": "Resume",

  // Waiting for the backend
  "server.waking":
    "The server is waking up. This can take a minute or two. Keep this page open and it will continue by itself.",
  "server.offline":
    "You seem to be offline. We'll keep trying and continue when your internet is back.",

  // Hub headings & chrome
  "hub.greeting": "Welcome back",
  "hub.mainTarget": "Main target",
  "hub.alsoPreparing": "also preparing",
  "hub.examCountdown": "EXAM COUNTDOWN",
  "hub.editDate": "Edit date",
  "hub.daysTo": "days to",
  "hub.setTargetDate": "Set target date for",
  "hub.setNextExamDate": "Set your next exam date",
  "hub.examToday": "today",
  "hub.questionsSeen": "questions seen",
  "hub.todaysPlan": "Today's plan",
  "hub.todaysPlan.sub": "Built from your due reviews, last session and weakest section",
  "hub.startSession": "Start session",
  "hub.questionsUnit": "questions",
  "hub.questionUnit": "question",
  "hub.step.review": "Review",
  "hub.step.new": "New",
  "hub.step.continue": "Continue",
  "hub.step.strengthen": "Strengthen",
  "hub.reviewNow": "Review now",
  "hub.startDrill": "Start drill",
  "hub.practice5": "Practice 5",
  "hub.todaysNumbers": "Today's numbers",
  "hub.kpi.dailyGoal": "Daily goal",
  "hub.kpi.moreToday": "more today",
  "hub.kpi.goalDone": "Daily goal complete",
  "hub.kpi.streak": "Streak",
  "hub.kpi.best": "Best",
  "hub.kpi.accuracy": "Accuracy",
  "hub.kpi.answers": "answers",
  "hub.kpi.seen": "Seen",
  "hub.kpi.neverSeen": "never seen",
  "hub.last7days": "Last 7 days",
  "hub.targetPerDay": "target/day",
  "hub.weakAreas": "Weak areas",
  "hub.accuracyLabel": "accuracy",
  "hub.quickPractice": "Quick practice",
  "hub.timedMock": "Timed Mock Exam",
  "hub.browseBank": "Browse questions",
  "hub.practiceWeakest": "Practice weakest",
  "hub.flashcard.title": "Quick Flashcard Review",
  "hub.flashcard.sub": "Flip active weak or unseen questions right from your dashboard",
  "hub.flashcard.dueBadge": "Needs Review",
  "hub.flashcard.newBadge": "Unseen Card",
  "hub.flashcard.flip": "Show Answer & Explanation",
  "hub.flashcard.hide": "Hide Answer",
  "hub.flashcard.stillLearning": "Still Learning",
  "hub.flashcard.gotIt": "Got It",
  "hub.flashcard.next": "Next Card",
  "hub.flashcard.openQuiz": "Open in Quiz",
  "hub.flashcard.neNote": "Question & answer notes are currently authored in Japanese / English.",
  "hub.flashcard.task.reading": "How do you read the highlighted word?",
  "hub.flashcard.task.meaning": "Choose the closest meaning / usage for the highlighted word.",
  "hub.flashcard.task.blank": "Choose the word or grammar that fits the blank.",
  "hub.flashcard.task.general": "Choose the best answer for this question.",
  "hub.profile.targetPrefix": "Daily target",
  "hub.profile.storedDevice": "stored on this device",
  "hub.profile.noDate": "no date set",

  // Stats headings
  "stats.title": "Statistics",
  "stats.overall": "Overall",
  "stats.byExam": "By exam",
  "stats.bySection": "By section",
  "stats.settings": "Settings",
  "stats.dangerZone": "Danger zone",

  // Mock exam chrome
  "mock.title": "Mock Exam",
  "mock.start": "Start Mock Exam",
  "mock.markReview": "Mark for Review",
  "mock.marked": "Marked for Review",
  "mock.submit": "Submit",
  "mock.results": "Results",

  ...settingsEn,
} as const;

export type TranslationKey = keyof typeof en;

const ja: Record<TranslationKey, string> = {
  "nav.home": "ホーム",
  "nav.mock": "模擬試験",
  "nav.mock.short": "模試",
  "nav.quiz": "練習",
  "nav.bank": "問題集",
  "nav.stats": "統計",
  "nav.language": "言語",
  "help.contact": "お困りのときの連絡先：",
  "maintenance.title": "ただいまメンテナンス中です",
  "nav.menu": "メニュー",
  "nav.account": "アカウント",
  "nav.level": "試験レベル",
  "action.login": "ログイン",
  "action.signup": "新規登録",
  "action.logout": "ログアウト",
  "notif.title": "お知らせ",
  "notif.new": "新着",
  "notif.empty": "お知らせはまだありません",
  "notif.back": "お知らせ一覧",
  "notif.close": "閉じる",
  "action.export": "バックアップを書き出す",
  "action.profile": "プロフィール",

  // Shared actions
  "common.save": "保存",
  "common.cancel": "キャンセル",
  "common.clear": "クリア",
  "common.export": "書き出す",
  "common.resume": "続ける",
  "server.waking":
    "サーバーを起動しています。1〜2分かかることがあります。このページを開いたままお待ちください。自動で続きます。",
  "server.offline":
    "インターネットに接続されていないようです。接続が戻ると自動で続きます。",

  // Hub headings & chrome
  "hub.greeting": "おかえりなさい",
  "hub.mainTarget": "メイン目標",
  "hub.alsoPreparing": "並行学習中",
  "hub.examCountdown": "試験カウントダウン",
  "hub.editDate": "日付を編集",
  "hub.daysTo": "日後 ·",
  "hub.setTargetDate": "目標日を設定:",
  "hub.setNextExamDate": "次の試験日を設定",
  "hub.examToday": "本日",
  "hub.questionsSeen": "学習済み問題",
  "hub.todaysPlan": "今日のプラン",
  "hub.todaysPlan.sub": "復習・前回のセッション・弱点分野から作成",
  "hub.startSession": "セッション開始",
  "hub.questionsUnit": "問",
  "hub.questionUnit": "問",
  "hub.step.review": "復習",
  "hub.step.new": "新規",
  "hub.step.continue": "続ける",
  "hub.step.strengthen": "強化",
  "hub.reviewNow": "今すぐ復習",
  "hub.startDrill": "練習を始める",
  "hub.practice5": "5問練習",
  "hub.todaysNumbers": "今日の記録",
  "hub.kpi.dailyGoal": "今日の目標",
  "hub.kpi.moreToday": "残り",
  "hub.kpi.goalDone": "今日の目標達成",
  "hub.kpi.streak": "連続日数",
  "hub.kpi.best": "最高記録",
  "hub.kpi.accuracy": "正答率",
  "hub.kpi.answers": "解答数",
  "hub.kpi.seen": "閲覧済み",
  "hub.kpi.neverSeen": "未学習",
  "hub.last7days": "過去7日間",
  "hub.targetPerDay": "目標/日",
  "hub.weakAreas": "弱点分野",
  "hub.accuracyLabel": "正答率",
  "hub.quickPractice": "クイック練習",
  "hub.timedMock": "時間制限模試",
  "hub.browseBank": "問題一覧を見る",
  "hub.practiceWeakest": "弱点を練習",
  "hub.flashcard.title": "フラッシュカード復習",
  "hub.flashcard.sub": "間違えた問題や未学習問題をダッシュボード上で素早く確認",
  "hub.flashcard.dueBadge": "要復習",
  "hub.flashcard.newBadge": "新規カード",
  "hub.flashcard.flip": "答えと解説を表示",
  "hub.flashcard.hide": "答えを隠す",
  "hub.flashcard.stillLearning": "もう一度",
  "hub.flashcard.gotIt": "覚えた",
  "hub.flashcard.next": "次のカード",
  "hub.flashcard.openQuiz": "クイズで解く",
  "hub.flashcard.neNote": "問題文と解説は日本語・英語で記載されています。",
  "hub.flashcard.task.reading": "ハイライトされた言葉の読み方を選んでください。",
  "hub.flashcard.task.meaning": "ハイライトされた言葉の意味・使い方として最も近いものを選んでください。",
  "hub.flashcard.task.blank": "（　）に入る最も適切なものを選んでください。",
  "hub.flashcard.task.general": "最も適切な答えを選んでください。",
  "hub.profile.targetPrefix": "1日の目標",
  "hub.profile.storedDevice": "この端末に保存",
  "hub.profile.noDate": "日付未設定",

  // Stats headings
  "stats.title": "統計",
  "stats.overall": "全体",
  "stats.byExam": "試験別",
  "stats.bySection": "セクション別",
  "stats.settings": "設定",
  "stats.dangerZone": "危険な操作",

  // Mock exam chrome
  "mock.title": "模擬試験",
  "mock.start": "模擬試験を開始",
  "mock.markReview": "後で見直す",
  "mock.marked": "見直し予定",
  "mock.submit": "提出",
  "mock.results": "結果",

  ...settingsJa,
};

const ne: Record<TranslationKey, string> = {
  "nav.home": "गृहपृष्ठ",
  "nav.mock": "नमुना परीक्षा",
  "nav.mock.short": "नमुना",
  "nav.quiz": "अभ्यास",
  "nav.bank": "प्रश्न बैंक",
  "nav.stats": "तथ्याङ्क",
  "nav.language": "भाषा",
  "help.contact": "सहायता चाहियो? सम्पर्क:",
  "maintenance.title": "वेबसाइटमा काम भइरहेको छ",
  "nav.menu": "मेनु",
  "nav.account": "खाता",
  "nav.level": "परीक्षा स्तर",
  "action.login": "लग इन",
  "action.signup": "साइन अप",
  "action.logout": "लग आउट",
  "notif.title": "सूचनाहरू",
  "notif.new": "नयाँ",
  "notif.empty": "अहिलेसम्म कुनै सूचना छैन",
  "notif.back": "सबै सूचनाहरू",
  "notif.close": "बन्द गर्नुहोस्",
  "action.export": "ब्याकअप निर्यात गर्नुहोस्",
  "action.profile": "प्रोफाइल",

  // Shared actions
  "common.save": "सुरक्षित",
  "common.cancel": "रद्द",
  "common.clear": "हटाउनुहोस्",
  "common.export": "निर्यात",
  "common.resume": "जारी राख्नुहोस्",
  "server.waking":
    "सर्भर सुरु हुँदैछ। यसमा एक-दुई मिनेट लाग्न सक्छ। यो पेज खुला राख्नुहोस्, यो आफैँ अगाडि बढ्नेछ।",
  "server.offline":
    "तपाईं अफलाइन हुनुहुन्छ जस्तो छ। इन्टरनेट फर्केपछि यो आफैँ अगाडि बढ्नेछ।",

  // Hub headings & chrome
  "hub.greeting": "फेरि स्वागत छ",
  "hub.mainTarget": "मुख्य लक्ष्य",
  "hub.alsoPreparing": "साथै तयारी",
  "hub.examCountdown": "परीक्षा काउन्टडाउन",
  "hub.editDate": "मिति सच्याउनुहोस्",
  "hub.daysTo": "दिन बाँकी ·",
  "hub.setTargetDate": "लक्ष्य मिति राख्नुहोस्:",
  "hub.setNextExamDate": "अर्को परीक्षा मिति सेट गर्नुहोस्",
  "hub.examToday": "आज",
  "hub.questionsSeen": "हेरेका प्रश्नहरू",
  "hub.todaysPlan": "आजको अध्ययन योजना",
  "hub.todaysPlan.sub": "दोहोर्‍याउनुपर्ने प्रश्न, पछिल्लो सत्र र कमजोर खण्डबाट तयार गरिएको",
  "hub.startSession": "सत्र सुरु गर्नुहोस्",
  "hub.questionsUnit": "प्रश्न",
  "hub.questionUnit": "प्रश्न",
  "hub.step.review": "पुनरावलोकन",
  "hub.step.new": "नयाँ",
  "hub.step.continue": "निरन्तरता",
  "hub.step.strengthen": "सुधार",
  "hub.reviewNow": "अहिले दोहोर्‍याउनुहोस्",
  "hub.startDrill": "अभ्यास थाल्नुहोस्",
  "hub.practice5": "५ प्रश्न अभ्यास",
  "hub.todaysNumbers": "आजको प्रगति",
  "hub.kpi.dailyGoal": "दैनिक लक्ष्य",
  "hub.kpi.moreToday": "बाँकी आज",
  "hub.kpi.goalDone": "आजको लक्ष्य पूरा भयो",
  "hub.kpi.streak": "लगातार दिन",
  "hub.kpi.best": "उत्कृष्ट",
  "hub.kpi.accuracy": "सटीकता",
  "hub.kpi.answers": "उत्तरहरू",
  "hub.kpi.seen": "हेरिएको",
  "hub.kpi.neverSeen": "नहेरिएको",
  "hub.last7days": "पछिल्लो ७ दिन",
  "hub.targetPerDay": "दैनिक लक्ष्य",
  "hub.weakAreas": "कमजोर खण्डहरू",
  "hub.accuracyLabel": "सटीकता",
  "hub.quickPractice": "द्रुत अभ्यास",
  "hub.timedMock": "समयबद्ध नमुना परीक्षा",
  "hub.browseBank": "सबै प्रश्न हेर्नुहोस्",
  "hub.practiceWeakest": "कमजोर खण्ड अभ्यास",
  "hub.flashcard.title": "द्रुत फ्ल्यासकार्ड अभ्यास",
  "hub.flashcard.sub": "गल्ती भएका र नयाँ प्रश्नहरू ड्यासबोर्डबाटै तुरुन्त दोहोर्‍याउनुहोस्",
  "hub.flashcard.dueBadge": "दोहोर्‍याउनुपर्ने",
  "hub.flashcard.newBadge": "नयाँ कार्ड",
  "hub.flashcard.flip": "उत्तर र व्याख्या हेर्नुहोस्",
  "hub.flashcard.hide": "उत्तर लुकाउनुहोस्",
  "hub.flashcard.stillLearning": "फेरि अभ्यास",
  "hub.flashcard.gotIt": "बुझियो",
  "hub.flashcard.next": "अर्को कार्ड",
  "hub.flashcard.openQuiz": "क्विजमा खोल्नुहोस्",
  "hub.flashcard.neNote": "प्रश्न र व्याख्या अहिले जापानी / अंग्रेजीमा उपलब्ध छन्।",
  "hub.flashcard.task.reading": "चिन्ह लगाइएको शब्दको सही उच्चारण (पढाइ) छान्नुहोस्:",
  "hub.flashcard.task.meaning": "चिन्ह लगाइएको शब्दको मिल्दो अर्थ वा प्रयोग छान्नुहोस्:",
  "hub.flashcard.task.blank": "खाली ठाउँमा मिल्ने सही शब्द वा व्याकरण छान्नुहोस्:",
  "hub.flashcard.task.general": "तलका विकल्पहरूमध्ये सही उत्तर छान्नुहोस्:",
  "hub.profile.targetPrefix": "दैनिक लक्ष्य",
  "hub.profile.storedDevice": "यसै डिभाइसमा सुरक्षित",
  "hub.profile.noDate": "मिति तय छैन",

  // Stats headings
  "stats.title": "तथ्याङ्क",
  "stats.overall": "समग्र",
  "stats.byExam": "परीक्षा अनुसार",
  "stats.bySection": "खण्ड अनुसार",
  "stats.settings": "सेटिङहरू",
  "stats.dangerZone": "जोखिम क्षेत्र",

  // Mock exam chrome
  "mock.title": "नमुना परीक्षा",
  "mock.start": "नमुना परीक्षा सुरु गर्नुहोस्",
  "mock.markReview": "पुनरावलोकनका लागि चिन्ह",
  "mock.marked": "चिन्ह लगाइएको",
  "mock.submit": "बुझाउनुहोस्",
  "mock.results": "नतिजा",

  ...settingsNe,
};

const DICTIONARIES: Record<Locale, Partial<Record<TranslationKey, string>>> = {
  en,
  ja,
  ne,
};

/** Resolve a key for a locale, falling back to English for any gap. */
export function translate(locale: Locale, key: TranslationKey): string {
  return DICTIONARIES[locale]?.[key] ?? en[key];
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: TranslationKey) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function isLocale(value: string | null): value is Locale {
  return value === "en" || value === "ja" || value === "ne";
}

interface I18nProviderProps {
  children: ReactNode;
  /** The language for visitors who have not chosen one. */
  defaultLocale?: string;
  /** The language saved in the signed-in student's account; it wins over this device's. */
  accountLocale?: Locale;
  /** Called when the student picks a language, so it can be saved to the account. */
  onChooseLocale?: (locale: Locale) => void;
}

export function I18nProvider({
  children,
  defaultLocale = "en",
  accountLocale,
  onChooseLocale,
}: I18nProviderProps) {
  const [locale, setLocaleState] = useState<Locale>("en");

  // Hydrate the saved preference after mount (SSR renders `en`), and use the website's
  // default for someone who has none.
  const chosen = useRef(false);
  useEffect(() => {
    if (chosen.current) return;
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(LOCALE_KEY);
    } catch {
      // Ignore storage errors (private mode / quota)
    }
    if (isLocale(saved)) setLocaleState(saved);
    else if (isLocale(defaultLocale)) setLocaleState(defaultLocale);
  }, [defaultLocale]);

  // Keep <html lang> in sync for accessibility and correct font selection.
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const applyLocale = useCallback((next: Locale) => {
    chosen.current = true;
    setLocaleState(next);
    try {
      window.localStorage.setItem(LOCALE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (accountLocale) applyLocale(accountLocale);
  }, [accountLocale, applyLocale]);

  // The newest callback without making setLocale change on every render.
  const onChooseRef = useRef(onChooseLocale);
  useEffect(() => {
    onChooseRef.current = onChooseLocale;
  });

  const setLocale = useCallback(
    (next: Locale) => {
      applyLocale(next);
      onChooseRef.current?.(next);
    },
    [applyLocale]
  );

  const t = useCallback(
    (key: TranslationKey) => translate(locale, key),
    [locale]
  );

  const value = useMemo(
    () => ({ locale, setLocale, t }),
    [locale, setLocale, t]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error("useI18n must be used within an I18nProvider");
  }
  return ctx;
}
