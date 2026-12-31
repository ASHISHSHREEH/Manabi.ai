from __future__ import annotations

import json
from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class SectionQuotaSchema(BaseModel):
    section: str
    label: str
    target_count: int
    available_count: int
    duration_sec: int
    min_scaled_score: int | None = None
    max_scaled_score: int | None = None


class ExamCatalogItem(BaseModel):
    code: str
    name: str
    scoring_model: str
    pass_total: int
    max_score: int
    duration_sec: int
    total_available: int
    pass_rule_summary: str
    sections: list[SectionQuotaSchema]


class StartAttemptRequest(BaseModel):
    exam_code: str = Field(..., examples=["JFT", "N2"])
    mode: Literal["full", "section"] = "full"
    section: str | None = None
    question_limit: int | None = Field(default=None, ge=1, le=200)


class PublicOptionSchema(BaseModel):
    id: str
    text: str
    # The text with hiragana marked as {漢字|かんじ}; None when no word needs it.
    furigana: str | None = None


# --- Practice (answer-free question delivery + per-question grading) -----------
# These power guest + student self-study. Session responses NEVER contain answers;
# correctness and explanations are only returned by /practice/grade after the user
# commits an answer (or explicitly reveals), matching the mock-exam security model.
class PracticeSessionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    exam_code: str = Field(..., max_length=16)
    section: str = Field(default="ALL", max_length=32)
    limit: int = Field(default=20, ge=1, le=60)
    missed_only: bool = False


class QuestionMetaItem(BaseModel):
    """Content-free question metadata (no prompt, no answer) for client-side progress
    analytics and coverage counts. The actual prompts come per-session from /practice."""
    id: str
    exam: str
    section: str


class PracticePublicQuestion(BaseModel):
    # Mirrors the client Question shape (answer-free): choices are option texts in a
    # stable order; the client shuffles for display and grades each by option id.
    id: str
    exam: str
    section: str
    question: str
    choices: list[str]
    # The same texts with hiragana marked as {漢字|かんじ}; None when no word needs it.
    question_furigana: str | None = None
    choices_furigana: list[str | None] = Field(default_factory=list)
    audio_url: str | None = None
    # Short-lived token the client must echo (X-Practice-Token) to grade this question.
    grade_token: str | None = None


class PracticeSessionResponse(BaseModel):
    exam_code: str
    section: str
    questions: list[PracticePublicQuestion]


class PracticeGradeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question_id: str = Field(..., max_length=64)
    selected_option_id: str | None = Field(default=None, max_length=80)


class PracticeGradedOption(BaseModel):
    id: str
    text: str
    is_correct: bool
    explanation: str | None = None


class PracticeGradeResponse(BaseModel):
    question_id: str
    is_correct: bool
    correct_option_id: str
    explanation: str
    options: list[PracticeGradedOption]


class AttemptQuestionSchema(BaseModel):
    index: int
    question_id: str
    exam_code: str
    section: str
    topic_tag: str
    prompt: str
    prompt_furigana: str | None = None
    options: list[PublicOptionSchema]
    audio_url: str | None = None
    selected_option_id: str | None = None
    marked_for_review: bool = False
    time_spent_sec: int = 0


class AttemptStateResponse(BaseModel):
    id: str
    exam_code: str
    exam_name: str
    mode: str
    section_filter: str | None = None
    status: str
    is_paused: bool = False
    duration_sec: int
    remaining_sec: int
    started_at: datetime
    expires_at: datetime
    submitted_at: datetime | None = None
    questions: list[AttemptQuestionSchema]


class SaveAnswerRequest(BaseModel):
    selected_option_id: str | None = None
    marked_for_review: bool = False
    time_spent_sec: int = Field(default=0, ge=0)


class SaveAnswerResponse(BaseModel):
    attempt_id: str
    question_id: str
    selected_option_id: str | None
    marked_for_review: bool
    time_spent_sec: int
    saved_at: datetime


class SubmitAttemptRequest(BaseModel):
    total_time_sec: int | None = Field(default=None, ge=0)


class SectionScoreResult(BaseModel):
    section: str
    label: str
    correct: int
    total: int
    accuracy_pct: float
    scaled_score: int
    max_scaled_score: int
    min_scaled_score: int | None = None
    section_passed: bool
    time_spent_sec: int


class ScoreGroupResult(BaseModel):
    """One separately scored part of a JLPT exam, e.g. Language Knowledge (0-60)."""

    key: str
    label: str
    correct: int
    total: int
    scaled_score: int
    max_scaled_score: int
    min_scaled_score: int
    passed: bool


class GradedOptionReview(BaseModel):
    id: str
    text: str
    is_correct: bool
    explanation: str | None = None
    furigana: str | None = None


class GradedQuestionReview(BaseModel):
    index: int
    question_id: str
    exam_code: str
    section: str
    topic_tag: str
    prompt: str
    prompt_furigana: str | None = None
    explanation: str
    audio_url: str | None = None
    selected_option_id: str | None
    correct_option_id: str
    is_correct: bool
    marked_for_review: bool
    time_spent_sec: int
    options: list[GradedOptionReview]


class AttemptResultResponse(BaseModel):
    attempt_id: str
    exam_code: str
    exam_name: str
    mode: str
    scoring_model: str
    raw_correct: int
    raw_total: int
    accuracy_pct: float
    scaled_score: int
    max_score: int
    pass_total: int
    passed: bool
    pass_rule_summary: str
    total_time_sec: int
    weak_sections: list[str]
    weak_topics: list[str]
    section_scores: list[SectionScoreResult]
    # Empty for JFT, section mocks and results graded before parts were scored separately.
    score_groups: list[ScoreGroupResult] = Field(default_factory=list)
    # Sections of the exam this mock had no questions for; they are not in the score.
    untested_sections: list[str] = Field(default_factory=list)
    questions: list[GradedQuestionReview]
    submitted_at: datetime


class AttemptHistoryItem(BaseModel):
    attempt_id: str
    exam_code: str
    exam_name: str
    mode: str
    section_filter: str | None = None
    status: str
    raw_correct: int | None = None
    raw_total: int | None = None
    scaled_score: int | None = None
    max_score: int | None = None
    passed: bool | None = None
    # Resume support: live (unsubmitted) attempts carry the frozen/remaining clock and a
    # flag the lobby uses to offer "Resume" instead of showing them as a (0/0) result.
    remaining_sec: int | None = None
    resumable: bool = False
    started_at: datetime
    submitted_at: datetime | None = None


class MistakeItemResponse(BaseModel):
    question_id: str
    exam_code: str
    section: str
    topic_tag: str
    prompt: str
    wrong_count: int
    consecutive_correct: int
    status: str
    explanation: str
    updated_at: datetime


# Length caps guard against oversized payloads; semantic validation (email format,
# password strength, required fields) lives in the router so users get friendly,
# field-specific messages instead of raw Pydantic 422 errors.
class RegisterRequest(BaseModel):
    email: str = Field(..., max_length=255)
    password: str = Field(..., max_length=128)
    display_name: str = Field(..., max_length=100)


class LoginRequest(BaseModel):
    email: str = Field(..., max_length=255)
    password: str = Field(..., max_length=128)
    # Required when the account has MFA enabled (all admin accounts do).
    mfa_code: str | None = Field(default=None, max_length=12)


class UserPublicSchema(BaseModel):
    id: str
    email: str
    display_name: str
    daily_target: int
    exam_dates: dict[str, str]
    last_session: dict | None = None
    last_backup_at: datetime | None = None


class AuthResponse(BaseModel):
    token: str
    user: UserPublicSchema


class AuthMeResponse(BaseModel):
    authenticated: bool
    user: UserPublicSchema | None = None


class RecordAnswerRequest(BaseModel):
    question_id: str = Field(..., max_length=64)
    # The option the student picked. When present the SERVER grades it and `is_correct`
    # is ignored. Omit it only for self-rated reviews (flashcard "I knew it / I didn't"),
    # where the student's own rating is the whole point.
    selected_option_id: str | None = Field(default=None, max_length=64)
    is_correct: bool = False
    date_key: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")


class AccountResponse(BaseModel):
    email: str
    created_at: datetime
    # Signed-in sessions besides the one asking.
    other_devices: int


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., max_length=128)
    new_password: str = Field(..., max_length=128)


class ChangeEmailRequest(BaseModel):
    current_password: str = Field(..., max_length=128)
    new_email: str = Field(..., max_length=255)


class SignedOutDevicesResponse(BaseModel):
    signed_out: int


class StudentPreferences(BaseModel):
    """Settings-page choices. A field left out keeps what is saved."""
    model_config = ConfigDict(extra="forbid")
    language: Literal["en", "ja", "ne"] | None = None
    furigana: bool | None = None
    text_size: Literal["normal", "large", "xlarge"] | None = None
    session_size: Literal[10, 20, 30, 40] | None = None
    avatar_color: Literal["indigo", "sky", "emerald", "amber", "rose", "slate"] | None = None
    # "" goes back to the first letter of the name.
    avatar_icon: Literal["", "sakura", "fuji", "cat", "panda", "fox", "onigiri"] | None = None


# extra="forbid" so a self-service caller can never smuggle privileged fields such as
# role or is_active into their own profile update — those are admin-only, server-side.
class UpdateSettingsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    display_name: str | None = Field(default=None, min_length=1, max_length=100)
    daily_target: int | None = Field(default=None, ge=5, le=200)
    exam_dates: dict[str, str] | None = None
    # The student's working-toward level. "" clears it; otherwise must be a known level.
    target_exam: str | None = Field(default=None, max_length=16)
    last_session: dict | None = None
    preferences: StudentPreferences | None = None
    mark_backup: bool = False

    @field_validator("target_exam")
    @classmethod
    def _valid_target_exam(cls, v: str | None) -> str | None:
        if v is None:
            return None
        code = v.strip().upper()
        if code == "":
            return ""  # explicit clear
        if code not in {"ALL", "JFT", "N1", "N2", "N3", "N4", "N5"}:
            raise ValueError("target_exam must be a known level")
        return code

    # These two are free-form JSON persisted verbatim to the DB, so a signed-in student
    # could otherwise bloat storage with an arbitrarily large payload. Bound them tightly:
    # exam_dates is a handful of "LEVEL -> YYYY-MM-DD" entries; last_session is a small
    # UI-resume blob.
    @field_validator("exam_dates")
    @classmethod
    def _bound_exam_dates(cls, v: dict[str, str] | None) -> dict[str, str] | None:
        if v is None:
            return v
        if len(v) > 20:
            raise ValueError("too many exam_dates entries (max 20)")
        for key, val in v.items():
            if len(key) > 16 or len(val) > 32:
                raise ValueError("exam_dates keys/values are too long")
        return v

    @field_validator("last_session")
    @classmethod
    def _bound_last_session(cls, v: dict | None) -> dict | None:
        if v is None:
            return v
        if len(v) > 50:
            raise ValueError("last_session has too many fields (max 50)")
        if len(json.dumps(v, default=str)) > 20_000:
            raise ValueError("last_session payload is too large (max 20KB)")
        return v


class AdminIdentity(BaseModel):
    id: str
    email: str
    display_name: str
    role: str
    # Fine-grained admin tier + the resolved capability keys, so the console can disable
    # controls the current admin isn't allowed to use. NULL admin_role surfaces as "owner".
    admin_role: str | None = None
    permissions: list[str] = []


class AdminUserItem(BaseModel):
    """One row in the admin Users view. Never exposes password or session-token hashes —
    only identity, role, and login activity derived from the sessions table."""
    id: str
    email: str
    display_name: str
    role: str
    is_active: bool
    created_at: datetime
    last_login_at: datetime | None = None
    # Last sign-in, answer or mock, whichever is newest. An open session is not activity.
    last_active_at: datetime | None = None
    active_now: bool = False
    total_logins: int = 0
    active_sessions: int = 0
    # Admin tier (null for students, and for pre-RBAC admins where it means "owner").
    admin_role: str | None = None


class SetAdminRoleRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    # Validated against the live role catalogue server-side (roles are editable now).
    admin_role: str = Field(min_length=2, max_length=32)


class AdminRoleInfo(BaseModel):
    role: str
    label: str
    permissions: list[str]
    is_system: bool = False
    in_use: int = 0  # how many admin accounts currently resolve to this role


class AdminRolesCatalog(BaseModel):
    """The RBAC role catalogue for the admin UI's editable permission matrix."""
    roles: list[AdminRoleInfo]
    all_permissions: list[str]
    permission_labels: dict[str, str]


class CreateRoleRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=2, max_length=32)
    label: str = Field(default="", max_length=100)
    permissions: list[str] = Field(default_factory=list)


class UpdateRoleRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    label: str | None = Field(default=None, max_length=100)
    permissions: list[str]


class AdminOverviewExamCount(BaseModel):
    exam_code: str
    questions: int


class AdminOverview(BaseModel):
    """Real platform summary for the admin Overview. Every number is derived from the
    live tables — nothing is fabricated. `active_now` counts students who
    signed in, answered or used a mock in the last 15 minutes (same as the student list)."""
    total_students: int
    total_admins: int
    active_now: int
    # Students who answered or used a mock in the last 24 hours.
    studied_today: int
    # Active accounts that have not studied for 3 days or more.
    quiet_students: int
    total_questions: int
    total_exams: int
    attempts_total: int
    attempts_last_7d: int
    questions_by_exam: list[AdminOverviewExamCount]
    generated_at: datetime


class PlatformSettingsResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    site_name: str
    registration_enabled: bool
    guest_access_enabled: bool
    maintenance_mode: bool
    default_language: str
    support_contact: str
    maintenance_message: str
    default_daily_target: int
    max_students: int
    # The limits in force: the server's own ones until an admin sets others.
    tutor_daily_limit: int
    tutor_monthly_budget_usd: float
    updated_at: datetime | None = None
    updated_by: str | None = None


class UpdatePlatformSettingsRequest(BaseModel):
    """Partial update — only supplied fields change. extra='forbid' blocks attempts to
    smuggle unknown keys; every field is validated before it reaches the DB."""
    model_config = ConfigDict(extra="forbid")
    site_name: str | None = Field(default=None, min_length=1, max_length=100)
    registration_enabled: bool | None = None
    guest_access_enabled: bool | None = None
    maintenance_mode: bool | None = None
    default_language: Literal["en", "ja", "ne"] | None = None
    support_contact: str | None = Field(default=None, max_length=200)
    maintenance_message: str | None = Field(default=None, max_length=300)
    default_daily_target: int | None = Field(default=None, ge=5, le=200)
    max_students: int | None = Field(default=None, ge=0, le=100_000)
    tutor_daily_limit: int | None = Field(default=None, ge=0, le=200)
    tutor_monthly_budget_usd: float | None = Field(
        default=None, ge=0, le=1000, allow_inf_nan=False
    )

    @field_validator("support_contact", "maintenance_message")
    @classmethod
    def _strip_text(cls, v: str | None) -> str | None:
        return None if v is None else v.strip()

    @field_validator("site_name")
    @classmethod
    def _strip_nonempty_site_name(cls, v: str | None) -> str | None:
        if v is None:
            return None
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("site_name cannot be blank")
        return trimmed


class AdminActivityLogItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    actor_email: str | None = None
    action: str
    resource_type: str | None = None
    resource_id: str | None = None
    summary: str
    created_at: datetime


class AttentionItem(BaseModel):
    level: Literal["urgent", "warning", "info"]
    title: str
    detail: str
    view: str


class TutorUsage(BaseModel):
    """Ask Manabi AI since the first of the month."""
    spent_usd: float
    answered: int
    failed: int
    # Explanations saved so far: these are shown again for free.
    saved: int


class QuestionDoubt(BaseModel):
    question_id: str
    exam_code: str
    section: str
    prompt: str
    doubt: str
    created_at: datetime


class SupportNoteItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    author_email: str
    body: str
    created_at: datetime


class SupportOpenMock(BaseModel):
    id: str
    exam_code: str
    section: str | None = None
    started_at: datetime
    paused: bool
    remaining_sec: int
    answered: int
    questions: int


class StudentSupportInfo(BaseModel):
    notes: list[SupportNoteItem]
    history: list[AdminActivityLogItem]
    open_mocks: list[SupportOpenMock]
    ai_used_today: int
    ai_daily_limit: int


class AddSupportNoteRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    body: str = Field(min_length=1, max_length=2000)


class SupportEmailRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, str_to_lower=True)
    email: str = Field(max_length=255, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class CloseMockRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    # True grades the answers so far; False throws the mock away.
    grade: bool


class AdminActivityLogPage(BaseModel):
    items: list[AdminActivityLogItem]
    total: int


class AppLogItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    level: str
    method: str
    path: str
    status: int | None = None
    message: str
    created_at: datetime


class AppLogPage(BaseModel):
    items: list[AppLogItem]
    total: int


class ResetPasswordResponse(BaseModel):
    """The new password, shown to the admin once. Only its hash is stored."""
    email: str
    temporary_password: str


class GrantAdminResponse(BaseModel):
    """Returned once when an account is promoted to admin. The TOTP secret is shown a
    single time so the granting admin can hand it to the new admin for authenticator
    enrolment — it is never stored in plaintext or re-returned afterwards."""
    email: str
    mfa_secret: str
    otpauth_uri: str


class SetUserActiveRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    is_active: bool


class UpdateUserProfileRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    display_name: str = Field(min_length=1, max_length=100)


class AdminMfaRevealRequest(BaseModel):
    """Re-authentication to reveal one's own MFA secret. A valid bearer token alone is not
    enough — the caller must prove live possession of the authenticator by entering a
    current code, so a stolen token (e.g. via XSS) can't exfiltrate the TOTP seed."""
    model_config = ConfigDict(extra="forbid")
    mfa_code: str = Field(min_length=6, max_length=10)


class AdminMfaResponse(BaseModel):
    """The current admin's own MFA enrolment details, so they can (re-)add their account
    to a phone authenticator app by scanning a QR. Self-only — an admin can only ever see
    their OWN secret, never another account's."""
    email: str
    mfa_secret: str
    otpauth_uri: str


class AnalyticsDayPoint(BaseModel):
    date: str
    right: int
    wrong: int
    blank: int
    students: int


class AnalyticsRegistrationDay(BaseModel):
    date: str
    count: int


class AnalyticsStudyHabit(BaseModel):
    label: str
    students: int


class AnalyticsContentUse(BaseModel):
    exam_code: str
    section: str
    questions: int
    questions_tried: int
    students: int


class AnalyticsMockUse(BaseModel):
    exam_code: str
    started: int
    finished: int
    still_open: int
    given_up: int


class AdminAnalytics(BaseModel):
    """Usage by registered students, derived entirely from real tables. Guests persist nothing
    server-side, so guest_tracking_enabled is False and no guest numbers are made up. The
    previous_* figures cover the same number of days just before the window. Percentages are
    None when there is nothing to measure."""
    window_days: int
    registered_students: int
    new_registrations: int
    previous_new_registrations: int
    active_students: int
    previous_active_students: int
    never_studied: int
    questions_answered: int
    previous_questions_answered: int
    questions_correct: int
    questions_blank: int
    accuracy_pct: float | None
    mock_started: int
    mock_completed: int
    completion_rate: float | None
    activity_by_day: list[AnalyticsDayPoint]
    registrations_by_day: list[AnalyticsRegistrationDay]
    study_habits: list[AnalyticsStudyHabit]
    content_use: list[AnalyticsContentUse]
    mocks_by_exam: list[AnalyticsMockUse]
    guest_tracking_enabled: bool
    generated_at: datetime


class LearningSection(BaseModel):
    exam_code: str
    section: str
    answers: int
    right: int
    accuracy_pct: float
    enough_answers: bool


class MissedQuestion(BaseModel):
    question_id: str
    exam_code: str
    section: str
    prompt: str
    students_tried: int
    students_missed: int


class MissedQuestionOption(BaseModel):
    text: str
    is_correct: bool
    picks: int


class MissedQuestionDetail(BaseModel):
    question_id: str
    prompt: str
    explanation: str
    options: list[MissedQuestionOption]
    mock_answers: int
    mock_blank: int
    doubt_key: bool


class LearningDayPoint(BaseModel):
    date: str
    right: int
    wrong: int


class MockLevelResult(BaseModel):
    exam_code: str
    finished: int
    passed: int
    avg_score_pct: float
    questions: int
    blank: int


class AdminLearningAnalytics(BaseModel):
    """How well students are doing, as totals across students. total_answered includes
    questions left blank in mocks; accuracy leaves them out. Mock figures cover full mocks,
    not single-section ones. Percentages are None when there is nothing to measure."""
    window_days: int
    total_answered: int
    total_correct: int
    total_blank: int
    overall_accuracy_pct: float | None
    previous_accuracy_pct: float | None
    previous_answered: int
    mock_completed: int
    mock_passed: int
    overall_pass_rate_pct: float | None
    section_mocks: int
    min_answers_for_section: int
    sections: list[LearningSection]
    missed_questions: list[MissedQuestion]
    accuracy_by_day: list[LearningDayPoint]
    mocks_by_exam: list[MockLevelResult]
    generated_at: datetime


class MockExamStat(BaseModel):
    exam_code: str
    exam_name: str
    started: int
    completed: int
    in_progress: int
    completion_rate: float
    passed: int
    pass_rate: float
    avg_scaled_score: float | None = None
    avg_accuracy_pct: float | None = None


class MockRecentAttempt(BaseModel):
    id: str
    exam_code: str
    user_id: str
    student_email: str
    student_name: str
    mode: str
    status: str
    started_at: datetime
    submitted_at: datetime | None = None
    scaled_score: int | None = None
    max_score: int | None = None
    passed: bool | None = None
    accuracy_pct: float | None = None


class AdminMockOverview(BaseModel):
    """Admin oversight of mock examinations — per-exam attempt/completion/pass aggregates
    plus the most recent attempts across all students. Derived from exam_attempts +
    exam_results; blueprints (sections, pass rules) live in the Levels view."""
    window_days: int
    total_attempts: int
    total_completed: int
    exams: list[MockExamStat]
    recent: list[MockRecentAttempt]
    generated_at: datetime


class StudentActivityDay(BaseModel):
    date: str
    answered: int
    correct: int


class StudentActivitySection(BaseModel):
    exam_code: str
    section: str
    attempts: int
    correct: int
    accuracy_pct: float


class StudentMockAttemptItem(BaseModel):
    id: str
    exam_code: str
    mode: str
    status: str
    started_at: datetime
    submitted_at: datetime | None = None
    scaled_score: int | None = None
    max_score: int | None = None
    passed: bool | None = None
    accuracy_pct: float | None = None


class AdminStudentRow(BaseModel):
    """One student on the admin Overview: are they studying, and where are they weak."""
    id: str
    email: str
    display_name: str
    is_active: bool = True
    # Chosen level, or else the one they have answered most. Null before any answer.
    level: str | None = None
    created_at: datetime
    last_active_at: datetime | None = None
    last_studied_at: datetime | None = None
    # No studying for a few days (counted from sign-up when they never started).
    is_quiet: bool
    answered_7d: int
    accuracy_7d: float | None = None
    weakest_section: str | None = None
    weakest_accuracy_pct: float | None = None
    last_mock: StudentMockAttemptItem | None = None


class AdminStudentCounts(BaseModel):
    """How many students are in each group of the admin list. Counted by the same rules as
    the list itself, so a number on the Overview always matches what it opens."""
    all: int
    quiet: int
    active_now: int
    studied_today: int


class AdminStudentPage(BaseModel):
    counts: AdminStudentCounts
    # Students matching the chosen group and search, across all pages.
    total: int
    limit: int
    offset: int
    students: list[AdminStudentRow]


class AdminStudentAnswerItem(BaseModel):
    """One question a student has answered, with their newest result. Practice and mock
    answers to the same question are counted together."""
    student_id: str
    student_name: str
    question_id: str
    exam_code: str
    section: str
    prompt: str
    explanation: str
    audio_url: str | None = None
    options: list[GradedOptionReview]
    times_seen: int
    times_correct: int
    last_correct: bool
    last_answered_at: datetime
    # The newest wrong choice. "none": never wrong. "blank": left empty in a mock.
    # "unknown": practice did not save the choice before 2026-12-31, or it was removed.
    wrong_choice: Literal["none", "chosen", "blank", "unknown"]
    wrong_option_id: str | None = None


class AdminStudentAnswerCounts(BaseModel):
    # Everything they saw, empty ones included.
    all: int
    # Without the ones left empty the last time.
    answered: int
    # Chose a wrong answer at least once.
    wrong: int
    # Chose a wrong answer the last time they saw it.
    still_wrong: int
    # Left empty the last time they saw it, in a mock.
    blank: int


class AdminStudentAnswerPage(BaseModel):
    counts: AdminStudentAnswerCounts
    total: int
    limit: int
    offset: int
    answers: list[AdminStudentAnswerItem]


class StudentActivityResponse(BaseModel):
    """Read-only per-student drill-down for the admin console. Exposes identity + login
    activity and study aggregates only — never the student's password/session hashes or
    raw answer text. All study figures are scoped to a single account."""
    id: str
    email: str
    display_name: str
    role: str
    created_at: datetime
    last_login_at: datetime | None = None
    window_days: int
    total_answered: int
    total_correct: int
    # Left empty in a mock: not an answer, so not part of the numbers above.
    total_blank: int
    accuracy_pct: float
    activity_by_day: list[StudentActivityDay]
    sections: list[StudentActivitySection]
    recent_mocks: list[StudentMockAttemptItem]
    generated_at: datetime


class AdminQuestionOption(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str | None = None
    text: str
    is_correct: bool = False
    explanation: str | None = None


class AdminQuestionDetail(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    exam_code: str
    section: str
    topic_tag: str
    prompt: str
    explanation: str
    source: str | None = None
    is_active: bool
    options: list[AdminQuestionOption]


class AdminQuestionListItem(BaseModel):
    id: str
    exam_code: str
    section: str
    topic_tag: str
    prompt: str
    is_active: bool
    option_count: int
    has_correct: bool


class AdminQuestionPage(BaseModel):
    items: list[AdminQuestionListItem]
    total: int


class QuestionOptionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(min_length=1, max_length=2000)
    is_correct: bool = False
    explanation: str | None = None


class QuestionUpsertRequest(BaseModel):
    """Create/replace a question. Exactly one correct option is enforced in the service.
    On update the full option set is replaced; historical grading is preserved because
    student_answers.is_correct was recorded at answer time (independent of the options)."""
    model_config = ConfigDict(extra="forbid")
    id: str | None = None
    exam_code: str = Field(min_length=1, max_length=16)
    section: str = Field(min_length=1, max_length=32)
    topic_tag: str = Field(default="general", max_length=64)
    prompt: str = Field(min_length=1, max_length=8000)
    explanation: str = Field(default="", max_length=8000)
    source: str | None = Field(default=None, max_length=120)
    is_active: bool = True
    options: list[QuestionOptionInput] = Field(min_length=2, max_length=8)


class ArchiveQuestionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    is_active: bool


class CsvImportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    # ~5MB ceiling: comfortably fits a full question-bank import while stopping an admin
    # (or a stolen admin token) from posting an unbounded body.
    csv_text: str = Field(max_length=5_000_000)
    commit: bool = False


class CsvRowError(BaseModel):
    row: int
    errors: list[str]


class CsvImportResult(BaseModel):
    total_rows: int
    valid_rows: int
    error_rows: int
    errors: list[CsvRowError]
    duplicate_ids: list[str]
    committed: bool
    imported: int


class AnnouncementItem(BaseModel):
    """One announcement as the admin console sees it — full state including drafts and the
    publish window."""
    model_config = ConfigDict(from_attributes=True)
    id: str
    title: str
    body: str
    level: str
    tone_name: str | None = None
    tone_color: str | None = None
    audience: str = "students"
    is_published: bool
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    created_at: datetime
    updated_at: datetime | None = None
    created_by: str | None = None
    updated_by: str | None = None


class AnnouncementUpsertRequest(BaseModel):
    """Create or replace an announcement. extra='forbid' so no unknown/privileged keys slip
    through; the service enforces a valid level and a sane start/end window."""
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=200)
    body: str = Field(default="", max_length=8000)
    level: Literal["info", "warning", "success"] = "info"
    tone_name: str | None = Field(default=None, max_length=40)
    # Goes into a style on every reader's page, so nothing but a plain hex colour.
    tone_color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    audience: Literal["students", "admins", "everyone"] = "students"
    is_published: bool = False
    starts_at: datetime | None = None
    ends_at: datetime | None = None

    @field_validator("title")
    @classmethod
    def _strip_title(cls, v: str) -> str:
        trimmed = v.strip()
        if not trimmed:
            raise ValueError("title cannot be blank")
        return trimmed

    @field_validator("tone_name")
    @classmethod
    def _strip_tone_name(cls, v: str | None) -> str | None:
        return (v or "").strip() or None

    @model_validator(mode="after")
    def _tone_is_complete(self) -> "AnnouncementUpsertRequest":
        if (self.tone_name is None) != (self.tone_color is None):
            raise ValueError("a custom tone needs both a name and a colour")
        return self


class SetPublishedRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    is_published: bool


class PublicAnnouncement(BaseModel):
    """What a reader (student or admin) needs to show it as a notification. Draft/window fields and author identity are intentionally omitted."""
    model_config = ConfigDict(from_attributes=True)
    id: str
    title: str
    body: str
    level: str
    tone_name: str | None = None
    tone_color: str | None = None
    starts_at: datetime | None = None
    # Lets the app show an edited or re-published announcement as new again.
    updated_at: datetime | None = None


class PlatformFlagItem(BaseModel):
    key: str
    label: str
    group: str
    enabled: bool
    description: str = ""


class PlatformFlagsResponse(BaseModel):
    flags: list[PlatformFlagItem]


class SetFlagRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool


class PublicConfig(BaseModel):
    """Student-facing runtime config: which features and interface languages are on."""
    features: dict[str, bool]
    languages: list[str]
    default_language: str
    site_name: str
    support_contact: str
    maintenance: bool
    maintenance_message: str
    signup_open: bool
    guest_access: bool
    # Texts an admin changed, by page content key. Missing ones use the website's own text.
    texts: dict[str, str]


class TutorExplainRequest(BaseModel):
    """Only says which question. The server looks up the question, the answer key and what
    the student chose, so nothing the browser sends can change them."""
    model_config = ConfigDict(extra="forbid")
    attempt_id: str = Field(max_length=64)
    question_id: str = Field(max_length=64)
    language: Literal["en", "ja", "ne"] = "en"


class TutorExplainResponse(BaseModel):
    # Empty when the student chose correctly.
    your_choice: str
    correct_choice: str
    remember: str
    # The AI thinks the question itself may be wrong; it has been reported to the admins.
    needs_check: bool


class PageContentItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    key: str
    value: str
    updated_at: datetime | None = None
    updated_by: str | None = None


class UpdatePageContentRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    value: str = Field(default="", max_length=20_000)


class StudentProgressSnapshotResponse(BaseModel):
    progress: dict[str, dict]
    daily_activity: dict[str, dict]
    daily_target: int
    profile_name: str
    exam_dates: dict[str, str]
    target_exam: str | None = None
    preferences: dict = {}
    last_session: dict | None = None
    last_backup_at: datetime | None = None

