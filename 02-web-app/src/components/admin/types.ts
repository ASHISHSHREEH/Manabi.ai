// Shared types for the admin console. These mirror the FastAPI admin schemas
// (app/schemas.py). The console is deliberately standalone — separate from the student
// app — so its types live here rather than in the shared student type modules.

export interface AdminIdentity {
  id: string;
  email: string;
  display_name: string;
  role: string;
}

export interface AdminUser {
  id: string;
  email: string;
  display_name: string;
  role: string;
  is_active: boolean;
  created_at: string;
  last_login_at: string | null;
  total_logins: number;
  active_sessions: number;
}

export interface AdminOverviewExamCount {
  exam_code: string;
  questions: number;
}

export interface AdminOverview {
  total_students: number;
  total_admins: number;
  active_now: number;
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
  updated_at: string | null;
  updated_by: string | null;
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

export interface AnalyticsDayPoint {
  date: string;
  answered: number;
  correct: number;
}

export interface AnalyticsRegistrationDay {
  date: string;
  count: number;
}

export interface AnalyticsSection {
  section: string;
  attempts: number;
  correct: number;
  accuracy_pct: number;
}

export interface AdminAnalytics {
  window_days: number;
  registered_students: number;
  new_registrations: number;
  active_students: number;
  questions_answered: number;
  questions_correct: number;
  accuracy_pct: number;
  mock_started: number;
  mock_completed: number;
  completion_rate: number;
  activity_by_day: AnalyticsDayPoint[];
  registrations_by_day: AnalyticsRegistrationDay[];
  top_sections: AnalyticsSection[];
  guest_tracking_enabled: boolean;
  generated_at: string;
}
