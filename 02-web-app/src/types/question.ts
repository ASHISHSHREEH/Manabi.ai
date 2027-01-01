import type { StudentPreferences } from "@/lib/preferences";

export const EXAM_OPTIONS = ["JFT", "N3", "N2", "N1", "N4"] as const;
export const SECTION_OPTIONS = ["vocabulary", "grammar", "reading", "listening"] as const;

export type ExamTag = (typeof EXAM_OPTIONS)[number];
export type SectionTag = (typeof SECTION_OPTIONS)[number];

/**
 * Client-side question shape — intentionally ANSWER-FREE. Correct answers,
 * per-choice explanations, and overall explanations are never shipped to the
 * browser; they are fetched per-answer from POST /api/v1/practice/grade so the
 * question bank (and therefore the mock-exam answer key) cannot be scraped.
 * The full answer-bearing records live only in the backend / seed file.
 */
export interface Question {
  id: string;
  exam: string;
  section: string;
  question: string;
  choices: string[];
  /** The same texts with hiragana marked as {漢字|かんじ}; null when no word needs it. */
  question_furigana?: string | null;
  choices_furigana?: (string | null)[];
  source?: string;
  /** Listening audio URL from the backend; absent/null = text-only (transcript shown). */
  audio_url?: string | null;
}

/**
 * Content-free question metadata used for client-side coverage/progress analytics.
 * Carries no prompt or answer text — the full question bank is never bulk-shipped to
 * the browser; prompts arrive per practice session from the backend.
 */
export interface QuestionMeta {
  id: string;
  exam: string;
  section: string;
}

/** Per-choice grading detail returned by /practice/grade after an answer is committed. */
export interface GradedChoice {
  id: string;
  text: string;
  is_correct: boolean;
  explanation?: string | null;
}

/** Authoritative grade for a single practice/flashcard question (answer key for ONE item). */
export interface PracticeGrade {
  question_id: string;
  is_correct: boolean;
  correct_option_id: string;
  explanation: string;
  options: GradedChoice[];
}

export interface QuestionResult {
  times_seen: number;
  times_correct: number;
  last_seen: string;
  last_correct: boolean;
}

export type ProgressMap = Record<string, QuestionResult>;

export interface DailyActivity {
  answered: number;
  correct: number;
}

export type DailyActivityMap = Record<string, DailyActivity>;

export interface StudyTask {
  id: string;
  title: string;
  due: string;
  done: boolean;
}

export interface LastPracticeSession {
  exam: string;
  section: string;
  updatedAt: string;
}

export interface UserStudyState {
  dailyActivity: DailyActivityMap;
  dailyTarget: number;
  tasks: StudyTask[];
  profileName?: string;
  examDates?: Record<string, string>;
  targetExam?: string;
  preferences: StudentPreferences;
  lastBackupAt?: string;
  lastSession?: LastPracticeSession;
}

export type AppView = "hub" | "mock" | "quiz" | "bank" | "stats" | "settings";

export type AuthMode = "loading" | "guest" | "authenticated";

export interface AuthUser {
  id: string;
  email: string;
  display_name: string;
  daily_target: number;
  exam_dates: Record<string, string>;
  last_session?: LastPracticeSession | null;
  last_backup_at?: string | null;
}

export interface MockSectionQuota {
  section: string;
  label: string;
  target_count: number;
  available_count: number;
  duration_sec: number;
  min_scaled_score?: number | null;
  max_scaled_score?: number | null;
}

export interface ExamCatalogItem {
  code: string;
  name: string;
  scoring_model: string;
  pass_total: number;
  max_score: number;
  duration_sec: number;
  total_available: number;
  pass_rule_summary: string;
  sections: MockSectionQuota[];
}

export interface MockPublicOption {
  id: string;
  text: string;
  /** The text with hiragana marked as {漢字|かんじ}; null when no word needs it. */
  furigana?: string | null;
}

export interface MockAttemptQuestion {
  index: number;
  question_id: string;
  exam_code: string;
  section: string;
  topic_tag: string;
  prompt: string;
  prompt_furigana?: string | null;
  options: MockPublicOption[];
  audio_url?: string | null;
  selected_option_id: string | null;
  marked_for_review: boolean;
  time_spent_sec: number;
}

export interface MockAttemptState {
  id: string;
  exam_code: string;
  exam_name: string;
  mode: "full" | "section";
  section_filter?: string | null;
  status: string;
  is_paused?: boolean;
  duration_sec: number;
  remaining_sec: number;
  started_at: string;
  expires_at: string;
  submitted_at?: string | null;
  questions: MockAttemptQuestion[];
}

export interface MockSectionScoreResult {
  section: string;
  label: string;
  correct: number;
  total: number;
  accuracy_pct: number;
  scaled_score: number;
  max_scaled_score: number;
  min_scaled_score?: number | null;
  section_passed: boolean;
  time_spent_sec: number;
}

/** One separately scored part of a JLPT exam, e.g. Language Knowledge (0-60). */
export interface MockScoreGroup {
  key: string;
  label: string;
  correct: number;
  total: number;
  scaled_score: number;
  max_scaled_score: number;
  min_scaled_score: number;
  passed: boolean;
}

export interface MockGradedOptionReview {
  id: string;
  text: string;
  furigana?: string | null;
  is_correct: boolean;
  explanation?: string | null;
}

export interface MockGradedQuestionReview {
  index: number;
  question_id: string;
  exam_code: string;
  section: string;
  topic_tag: string;
  prompt: string;
  prompt_furigana?: string | null;
  explanation: string;
  audio_url?: string | null;
  selected_option_id: string | null;
  correct_option_id: string;
  is_correct: boolean;
  marked_for_review: boolean;
  time_spent_sec: number;
  options: MockGradedOptionReview[];
}

export interface MockAttemptResult {
  attempt_id: string;
  exam_code: string;
  exam_name: string;
  mode: "full" | "section";
  scoring_model: string;
  raw_correct: number;
  raw_total: number;
  accuracy_pct: number;
  scaled_score: number;
  max_score: number;
  pass_total: number;
  passed: boolean;
  pass_rule_summary: string;
  total_time_sec: number;
  weak_sections: string[];
  weak_topics: string[];
  section_scores: MockSectionScoreResult[];
  /** Missing or empty for JFT, section mocks, and results graded before parts were scored. */
  score_groups?: MockScoreGroup[];
  /** Exam sections this mock had no questions for; they are not part of the score. */
  untested_sections?: string[];
  questions: MockGradedQuestionReview[];
  submitted_at: string;
}

export interface MockAttemptHistoryItem {
  attempt_id: string;
  exam_code: string;
  exam_name: string;
  mode: "full" | "section";
  section_filter?: string | null;
  status: string;
  raw_correct?: number | null;
  raw_total?: number | null;
  scaled_score?: number | null;
  max_score?: number | null;
  passed?: boolean | null;
  remaining_sec?: number | null;
  resumable?: boolean;
  started_at: string;
  submitted_at?: string | null;
}
