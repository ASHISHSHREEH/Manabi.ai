// Shared types for the admin console. These mirror the FastAPI admin schemas
// (app/schemas.py). The console is deliberately standalone — separate from the student
// app — so its types live here rather than in the shared student type modules.

import type { WrongChoice } from "@/lib/studentAnswers";
import type { MockGradedOptionReview } from "@/types/question";

export interface AdminIdentity {
  id: string;
  email: string;
  display_name: string;
  role: string;
  admin_role?: string | null;
  permissions?: string[];
}

export interface AdminRoleInfo {
  role: string;
  label: string;
  permissions: string[];
  is_system: boolean;
  in_use: number;
}

export interface AdminRolesCatalog {
  roles: AdminRoleInfo[];
  all_permissions: string[];
  permission_labels: Record<string, string>;
}

export interface AdminUser {
  id: string;
  email: string;
  display_name: string;
  role: string;
  is_active: boolean;
  created_at: string;
  last_login_at: string | null;
  /** Last sign-in, answer or mock, whichever is newest. */
  last_active_at: string | null;
  /** Did something in the last 15 minutes. */
  active_now: boolean;
  total_logins: number;
  active_sessions: number;
  admin_role?: string | null;
}

export interface AdminOverviewExamCount {
  exam_code: string;
  questions: number;
}

export interface AdminOverview {
  total_students: number;
  total_admins: number;
  /** Students seen in the last 15 minutes. */
  active_now: number;
  /** Students who studied in the last 24 hours. */
  studied_today: number;
  quiet_students: number;
  total_questions: number;
  total_exams: number;
  attempts_total: number;
  attempts_last_7d: number;
  questions_by_exam: AdminOverviewExamCount[];
  generated_at: string;
}

export interface PlatformSettings {
  site_name: string;
  registration_enabled: boolean;
  guest_access_enabled: boolean;
  maintenance_mode: boolean;
  default_language: string;
  support_contact: string;
  maintenance_message: string;
  default_daily_target: number;
  /** 0 means no limit. */
  max_students: number;
  tutor_daily_limit: number;
  tutor_monthly_budget_usd: number;
  updated_at: string | null;
  updated_by: string | null;
}

/** Ask Manabi AI since the first of the month. */
export interface TutorUsage {
  spent_usd: number;
  answered: number;
  failed: number;
  saved: number;
}

export interface AttentionItem {
  level: "urgent" | "warning" | "info";
  title: string;
  detail: string;
  /** Admin screen where it can be dealt with. */
  view: string;
}

export interface QuestionDoubt {
  question_id: string;
  exam_code: string;
  section: string;
  prompt: string;
  doubt: string;
  created_at: string;
}

export interface SupportNote {
  id: string;
  author_email: string;
  body: string;
  created_at: string;
}

export interface SupportOpenMock {
  id: string;
  exam_code: string;
  section: string | null;
  started_at: string;
  paused: boolean;
  remaining_sec: number;
  answered: number;
  questions: number;
}

export interface StudentSupportInfo {
  notes: SupportNote[];
  history: AdminActivityLogItem[];
  open_mocks: SupportOpenMock[];
  ai_used_today: number;
  ai_daily_limit: number;
  daily_target: number;
  target_exam: string | null;
}

export interface GrantAdminResult {
  email: string;
  mfa_secret: string;
  otpauth_uri: string;
}

export interface AdminMfa {
  email: string;
  mfa_secret: string;
  otpauth_uri: string;
}

export interface ExamSectionQuota {
  section: string;
  label: string;
  target_count: number;
  available_count: number;
  duration_sec: number;
  min_scaled_score: number | null;
  max_scaled_score: number | null;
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
  sections: ExamSectionQuota[];
}

export interface MockExamStat {
  exam_code: string;
  exam_name: string;
  started: number;
  completed: number;
  in_progress: number;
  completion_rate: number;
  passed: number;
  pass_rate: number;
  avg_scaled_score: number | null;
  avg_accuracy_pct: number | null;
}

export interface MockRecentAttempt {
  id: string;
  exam_code: string;
  user_id: string;
  student_email: string;
  student_name: string;
  mode: string;
  status: string;
  started_at: string;
  submitted_at: string | null;
  scaled_score: number | null;
  max_score: number | null;
  passed: boolean | null;
  accuracy_pct: number | null;
}

export interface AdminMockOverview {
  window_days: number;
  total_attempts: number;
  total_completed: number;
  exams: MockExamStat[];
  recent: MockRecentAttempt[];
  generated_at: string;
}

export interface LearningSection {
  exam_code: string;
  section: string;
  answers: number;
  right: number;
  accuracy_pct: number;
  enough_answers: boolean;
}

export interface MissedQuestion {
  question_id: string;
  exam_code: string;
  section: string;
  prompt: string;
  students_tried: number;
  students_missed: number;
}

export interface MissedQuestionDetail {
  question_id: string;
  prompt: string;
  explanation: string;
  options: { text: string; is_correct: boolean; picks: number }[];
  mock_answers: number;
  mock_blank: number;
  doubt_key: boolean;
}

export interface MockLevelResult {
  exam_code: string;
  finished: number;
  passed: number;
  avg_score_pct: number;
  questions: number;
  blank: number;
}

export interface AdminLearningAnalytics {
  window_days: number;
  total_answered: number;
  total_correct: number;
  total_blank: number;
  overall_accuracy_pct: number | null;
  previous_accuracy_pct: number | null;
  previous_answered: number;
  mock_completed: number;
  mock_passed: number;
  overall_pass_rate_pct: number | null;
  section_mocks: number;
  min_answers_for_section: number;
  sections: LearningSection[];
  missed_questions: MissedQuestion[];
  accuracy_by_day: { date: string; right: number; wrong: number }[];
  mocks_by_exam: MockLevelResult[];
  generated_at: string;
}

export interface StudentActivityDay {
  date: string;
  answered: number;
  correct: number;
}

export interface StudentActivitySection {
  exam_code: string;
  section: string;
  attempts: number;
  correct: number;
  accuracy_pct: number;
}

export interface StudentMockAttemptItem {
  id: string;
  exam_code: string;
  mode: string;
  status: string;
  started_at: string;
  submitted_at: string | null;
  scaled_score: number | null;
  max_score: number | null;
  passed: boolean | null;
  accuracy_pct: number | null;
}

export interface StudentActivity {
  id: string;
  email: string;
  display_name: string;
  role: string;
  created_at: string;
  last_login_at: string | null;
  window_days: number;
  total_answered: number;
  total_correct: number;
  /** Left empty in mocks; not counted as answers. */
  total_blank: number;
  accuracy_pct: number;
  activity_by_day: StudentActivityDay[];
  sections: StudentActivitySection[];
  recent_mocks: StudentMockAttemptItem[];
  generated_at: string;
}

export interface AdminQuestionOption {
  id?: string | null;
  text: string;
  is_correct: boolean;
  explanation?: string | null;
}

export interface AdminQuestionDetail {
  id: string;
  exam_code: string;
  section: string;
  topic_tag: string;
  prompt: string;
  explanation: string;
  source: string | null;
  is_active: boolean;
  options: AdminQuestionOption[];
}

export interface AdminQuestionListItem {
  id: string;
  exam_code: string;
  section: string;
  topic_tag: string;
  prompt: string;
  is_active: boolean;
  option_count: number;
  has_correct: boolean;
}

export interface PlatformFlagItem {
  key: string;
  label: string;
  group: string;
  enabled: boolean;
  description: string;
}

export interface PlatformFlagsResponse {
  flags: PlatformFlagItem[];
}

export interface AdminQuestionPage {
  items: AdminQuestionListItem[];
  total: number;
}

export interface CsvRowError {
  row: number;
  errors: string[];
}

export interface CsvImportResult {
  total_rows: number;
  valid_rows: number;
  error_rows: number;
  errors: CsvRowError[];
  duplicate_ids: string[];
  committed: boolean;
  imported: number;
}

export interface AdminActivityLogItem {
  id: string;
  actor_email: string | null;
  action: string;
  resource_type: string | null;
  resource_id: string | null;
  summary: string;
  created_at: string;
}

export interface AdminActivityLogPage {
  items: AdminActivityLogItem[];
  total: number;
}

export interface AdminAnnouncement {
  id: string;
  title: string;
  body: string;
  level: "info" | "warning" | "success";
  tone_name: string | null;
  tone_color: string | null;
  audience: "students" | "admins" | "everyone";
  is_published: boolean;
  starts_at: string | null;
  ends_at: string | null;
  created_at: string;
  updated_at: string | null;
  created_by: string | null;
  updated_by: string | null;
}

export interface AdminPageContentItem {
  key: string;
  value: string;
  updated_at: string | null;
  updated_by: string | null;
}

export interface AppLogItem {
  id: string;
  level: string;
  method: string;
  path: string;
  status: number | null;
  message: string;
  created_at: string;
}

export interface AppLogPage {
  items: AppLogItem[];
  total: number;
}

export interface AnalyticsContentUse {
  exam_code: string;
  section: string;
  questions: number;
  questions_tried: number;
  students: number;
}

export interface AnalyticsMockUse {
  exam_code: string;
  started: number;
  finished: number;
  still_open: number;
  given_up: number;
}

export interface AdminAnalytics {
  window_days: number;
  registered_students: number;
  new_registrations: number;
  previous_new_registrations: number;
  active_students: number;
  previous_active_students: number;
  never_studied: number;
  questions_answered: number;
  previous_questions_answered: number;
  questions_correct: number;
  questions_blank: number;
  accuracy_pct: number | null;
  mock_started: number;
  mock_completed: number;
  completion_rate: number | null;
  activity_by_day: { date: string; right: number; wrong: number; blank: number; students: number }[];
  registrations_by_day: { date: string; count: number }[];
  study_habits: { label: string; students: number }[];
  content_use: AnalyticsContentUse[];
  mocks_by_exam: AnalyticsMockUse[];
  guest_tracking_enabled: boolean;
  generated_at: string;
}

/** One student on the Overview list (GET /api/v1/admin/student-roster). */
export interface AdminStudentRow {
  id: string;
  email: string;
  display_name: string;
  is_active: boolean;
  level: string | null;
  created_at: string;
  last_active_at: string | null;
  last_studied_at: string | null;
  is_quiet: boolean;
  answered_7d: number;
  accuracy_7d: number | null;
  weakest_section: string | null;
  weakest_accuracy_pct: number | null;
  last_mock: StudentMockAttemptItem | null;
}

export type StudentGroup = "all" | "quiet" | "active_now" | "studied_today";

export interface AdminStudentPage {
  counts: Record<StudentGroup, number>;
  total: number;
  limit: number;
  offset: number;
  students: AdminStudentRow[];
}

export type AnswerGroup = "all" | "answered" | "wrong" | "still_wrong" | "blank";

/** One question a student answered, with their newest result. */
export interface AdminStudentAnswer {
  student_id: string;
  student_name: string;
  question_id: string;
  exam_code: string;
  section: string;
  prompt: string;
  explanation: string;
  audio_url: string | null;
  options: MockGradedOptionReview[];
  times_seen: number;
  times_correct: number;
  last_correct: boolean;
  last_answered_at: string;
  wrong_choice: WrongChoice;
  wrong_option_id: string | null;
}

export interface AdminStudentAnswerPage {
  counts: Record<AnswerGroup, number>;
  total: number;
  limit: number;
  offset: number;
  answers: AdminStudentAnswer[];
}
