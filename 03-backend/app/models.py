from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_uuid() -> str:
    return str(uuid4())


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    display_name: Mapped[str] = mapped_column(String(100), nullable=False, default="Student")
    password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    role: Mapped[str] = mapped_column(String(24), nullable=False, default="student")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    # Fine-grained admin tier, meaningful only when role == "admin". NULL is treated as
    # "owner" (full access) so every pre-RBAC admin keeps all capabilities — roles only ever
    # REMOVE abilities, never silently grant them. See app/services/permissions.py.
    admin_role: Mapped[str | None] = mapped_column(String(24), nullable=True)
    # TOTP multi-factor auth (required for admin accounts; optional for students).
    mfa_secret: Mapped[str | None] = mapped_column(String(64), nullable=True)
    mfa_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # Highest TOTP time-step already accepted for this user. A login must present a code
    # from a strictly newer step, so the same 6-digit code can't be replayed inside its
    # (up to 90s) validity window. NULL = no code consumed yet.
    mfa_last_step: Mapped[int | None] = mapped_column(Integer, nullable=True)
    preferred_lang: Mapped[str] = mapped_column(String(16), nullable=False, default="en")
    # The level the student is working toward (e.g. "N2", "JFT"). Drives the dashboard's
    # landing level so it persists across refresh/devices. NULL = not chosen yet.
    target_exam: Mapped[str | None] = mapped_column(String(16), nullable=True)
    daily_target: Mapped[int] = mapped_column(Integer, nullable=False, default=20)
    exam_dates_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    last_session_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    # Only what the student changed on their settings page (see StudentPreferences).
    preferences_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    last_backup_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    attempts: Mapped[list[ExamAttempt]] = relationship(back_populates="user", cascade="all, delete-orphan")
    sessions: Mapped[list[UserSession]] = relationship(back_populates="user", cascade="all, delete-orphan")


class UserSession(Base):
    __tablename__ = "user_sessions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped[User] = relationship(back_populates="sessions")


class StudentQuestionProgress(Base):
    __tablename__ = "student_question_progress"
    __table_args__ = (UniqueConstraint("user_id", "question_id", name="uq_student_question_prog"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    question_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("questions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    times_seen: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    times_correct: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_seen: Mapped[str] = mapped_column(String(16), nullable=False)
    last_correct: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class StudentDailyActivity(Base):
    __tablename__ = "student_daily_activity"
    __table_args__ = (UniqueConstraint("user_id", "date_key", name="uq_student_daily_act"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    date_key: Mapped[str] = mapped_column(String(16), index=True, nullable=False)
    answered: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    correct: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Exam(Base):
    __tablename__ = "exams"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    code: Mapped[str] = mapped_column(String(16), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    scoring_model: Mapped[str] = mapped_column(String(32), nullable=False)
    pass_total: Mapped[int] = mapped_column(Integer, nullable=False)
    max_score: Mapped[int] = mapped_column(Integer, nullable=False)
    duration_sec: Mapped[int] = mapped_column(Integer, nullable=False)
    config_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)


class Question(Base):
    __tablename__ = "questions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    exam_code: Mapped[str] = mapped_column(String(16), index=True, nullable=False)
    section: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    topic_tag: Mapped[str] = mapped_column(String(64), nullable=False, default="general")
    prompt: Mapped[str] = mapped_column(Text, nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False, default="")
    source: Mapped[str | None] = mapped_column(String(120), nullable=True)
    # Listening audio: an https URL, or a bare filename resolved against AUDIO_BASE_URL.
    # NULL for every question without recorded audio (the transcript is then the prompt).
    audio_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    options: Mapped[list[QuestionOption]] = relationship(
        back_populates="question",
        cascade="all, delete-orphan",
        order_by="QuestionOption.display_order",
    )


class QuestionOption(Base):
    __tablename__ = "question_options"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    question_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("questions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    display_order: Mapped[int] = mapped_column(Integer, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    is_correct: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    explanation: Mapped[str | None] = mapped_column(Text, nullable=True)

    question: Mapped[Question] = relationship(back_populates="options")


class ExamAttempt(Base):
    __tablename__ = "exam_attempts"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    exam_code: Mapped[str] = mapped_column(String(16), index=True, nullable=False)
    mode: Mapped[str] = mapped_column(String(16), nullable=False, default="full")
    section_filter: Mapped[str | None] = mapped_column(String(32), nullable=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="in_progress")
    # Stores ordered list of {"question_id": str, "option_order": [option_id, ...]}
    question_snapshot_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    duration_sec: Mapped[int] = mapped_column(Integer, nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # When a student leaves a live mock (tab hidden, Exit, navigate away) the frozen
    # countdown is stored here so the clock pauses while they are gone. NULL means the
    # attempt is running (expires_at governs); an integer means it is paused with that
    # many seconds left. Resuming recomputes expires_at and clears this back to NULL.
    paused_remaining_sec: Mapped[int | None] = mapped_column(Integer, nullable=True)

    user: Mapped[User] = relationship(back_populates="attempts")
    answers: Mapped[list[StudentAnswer]] = relationship(
        back_populates="attempt", cascade="all, delete-orphan"
    )
    result: Mapped[ExamResult | None] = relationship(
        back_populates="attempt", cascade="all, delete-orphan", uselist=False
    )


class StudentAnswer(Base):
    __tablename__ = "student_answers"
    __table_args__ = (UniqueConstraint("attempt_id", "question_id", name="uq_attempt_question"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    attempt_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("exam_attempts.id", ondelete="CASCADE"), index=True, nullable=False
    )
    question_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("questions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    selected_option_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("question_options.id", ondelete="SET NULL"), nullable=True
    )
    marked_for_review: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    time_spent_sec: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_correct: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    answered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    attempt: Mapped[ExamAttempt] = relationship(back_populates="answers")


class ExamResult(Base):
    __tablename__ = "exam_results"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    attempt_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("exam_attempts.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    raw_correct: Mapped[int] = mapped_column(Integer, nullable=False)
    raw_total: Mapped[int] = mapped_column(Integer, nullable=False)
    accuracy_pct: Mapped[float] = mapped_column(Float, nullable=False)
    scaled_score: Mapped[int] = mapped_column(Integer, nullable=False)
    max_score: Mapped[int] = mapped_column(Integer, nullable=False)
    passed: Mapped[bool] = mapped_column(Boolean, nullable=False)
    total_time_sec: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    section_scores_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    weak_sections_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    weak_topics_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    attempt: Mapped[ExamAttempt] = relationship(back_populates="result")


class MistakeBank(Base):
    __tablename__ = "mistake_bank"
    __table_args__ = (UniqueConstraint("user_id", "question_id", name="uq_mistake_user_question"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    question_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("questions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    wrong_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    consecutive_correct: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active")
    last_wrong_option_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    last_attempt_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class LearningProgress(Base):
    __tablename__ = "learning_progress"
    __table_args__ = (UniqueConstraint("user_id", "exam_code", "section", name="uq_progress_scope"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    exam_code: Mapped[str] = mapped_column(String(16), nullable=False)
    section: Mapped[str] = mapped_column(String(32), nullable=False)
    attempts_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    correct_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    accuracy_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class AIConversation(Base):
    __tablename__ = "ai_conversations"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    mode: Mapped[str] = mapped_column(String(24), nullable=False, default="exam_help")
    exam_attempt_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("exam_attempts.id", ondelete="SET NULL"), nullable=True
    )
    question_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("questions.id", ondelete="SET NULL"), nullable=True
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False, default="Manabi AI Session")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    messages: Mapped[list[AIMessage]] = relationship(
        back_populates="conversation", cascade="all, delete-orphan"
    )


class AIMessage(Base):
    __tablename__ = "ai_messages"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    conversation_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("ai_conversations.id", ondelete="CASCADE"), index=True, nullable=False
    )
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    conversation: Mapped[AIConversation] = relationship(back_populates="messages")


class TutorExplanation(Base):
    """An AI explanation, saved so the next student who made the same choice gets it without
    another paid request. ``key`` covers everything the AI was told (see services/tutor.py),
    so correcting a question makes its old explanations unreachable."""
    __tablename__ = "tutor_explanations"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    question_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("questions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    model: Mapped[str] = mapped_column(String(64), nullable=False)
    your_choice: Mapped[str] = mapped_column(Text, nullable=False, default="")
    correct_choice: Mapped[str] = mapped_column(Text, nullable=False)
    remember: Mapped[str] = mapped_column(Text, nullable=False)
    # Why the AI thinks the question itself may be wrong. Empty when it has no doubt.
    doubt: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class TutorRequest(Base):
    """One request to the AI: what the per-student and monthly limits count. The row is
    written before the request with the most it can cost, then corrected, so requests running
    at the same time are already counted. It outlives the account: the money is still spent."""
    __tablename__ = "tutor_requests"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    user_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="SET NULL"), index=True, nullable=True
    )
    question_id: Mapped[str] = mapped_column(String(64), nullable=False)
    # "pending" | "done" | "failed" | "forgiven" (an admin gave the student a new allowance).
    # The last two do not count against the student, but their cost still counts for the month.
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")
    model: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    input_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    cost_usd: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True, nullable=False
    )


class PlatformSettings(Base):
    """Admin-editable platform configuration. Single-row table (fixed id) read/written via
    get_or_create_settings. These are the authoritative values the backend enforces — the
    frontend must never be the source of truth for e.g. registration/guest/maintenance."""
    __tablename__ = "platform_settings"

    id: Mapped[str] = mapped_column(String(16), primary_key=True, default="singleton")
    site_name: Mapped[str] = mapped_column(String(100), nullable=False, default="Manabi Prep")
    registration_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    guest_access_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    maintenance_mode: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    default_language: Mapped[str] = mapped_column(String(16), nullable=False, default="en")
    # How students reach a person, e.g. an email or LINE id. Empty shows no help line.
    support_contact: Mapped[str] = mapped_column(
        String(200), nullable=False, default="", server_default=""
    )
    # Shown while maintenance mode is on. Empty uses the standard sentence.
    maintenance_message: Mapped[str] = mapped_column(
        String(300), nullable=False, default="", server_default=""
    )
    default_daily_target: Mapped[int] = mapped_column(
        Integer, nullable=False, default=20, server_default="20"
    )
    # Sign-ups close by themselves at this many students. 0 means no limit.
    max_students: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    # Ask Manabi AI. NULL uses the server's own setting (see config.py).
    tutor_daily_limit: Mapped[int | None] = mapped_column(Integer, nullable=True)
    tutor_monthly_budget_usd: Mapped[float | None] = mapped_column(Float, nullable=True)
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_by: Mapped[str | None] = mapped_column(String(255), nullable=True)


class SupportNote(Base):
    """A private note admins keep about a student. Students never see it."""
    __tablename__ = "support_notes"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    author_email: Mapped[str] = mapped_column(String(255), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Announcement(Base):
    """Admin-authored announcement for students, admins or both (``audience``). It is visible
    only when ``is_published`` is true AND the current time is within the
    optional ``starts_at``/``ends_at`` window (either bound may be null = open-ended).
    Unpublished rows are drafts; retiring an announcement is a soft toggle, not a delete.
    Only signed-in accounts get announcements, and only the ones for their audience."""
    __tablename__ = "announcements"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False, default="")
    # Visual tone the UI renders: "info" | "warning" | "success".
    level: Mapped[str] = mapped_column(String(16), nullable=False, default="info")
    # A tone the admin made: a name plus a "#rrggbb" colour. Both are set or neither is; when
    # set they replace `level` on screen.
    tone_name: Mapped[str | None] = mapped_column(String(40), nullable=True)
    tone_color: Mapped[str | None] = mapped_column(String(7), nullable=True)
    # "students" | "admins" | "everyone"
    audience: Mapped[str] = mapped_column(
        String(16), nullable=False, default="students", server_default="students"
    )
    is_published: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    starts_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by: Mapped[str | None] = mapped_column(String(255), nullable=True)
    updated_by: Mapped[str | None] = mapped_column(String(255), nullable=True)


class PageContent(Base):
    """Admin-editable snippets of app page copy, addressed by a stable string ``key``
    (e.g. "landing.hero.title"). A simple key -> value store so marketing/info copy can be
    changed without a deploy. Not wired to the student app yet — admin authoring only."""
    __tablename__ = "page_content"

    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    value: Mapped[str] = mapped_column(Text, nullable=False, default="")
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_by: Mapped[str | None] = mapped_column(String(255), nullable=True)


class AppLog(Base):
    """Lightweight server-error log for the admin Application Logs view. Captures ONLY 5xx
    responses and unhandled exceptions (not routine 4xx client errors), best-effort, and is
    pruned to a cap so it never grows unbounded. Never stores request bodies, tokens, or
    secrets — only method, path, status, and a safe error message."""
    __tablename__ = "app_logs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    level: Mapped[str] = mapped_column(String(16), nullable=False, default="error")
    method: Mapped[str] = mapped_column(String(8), nullable=False, default="")
    path: Mapped[str] = mapped_column(String(300), nullable=False, default="")
    status: Mapped[int | None] = mapped_column(Integer, nullable=True)
    message: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True, nullable=False
    )


class PlatformFlag(Base):
    """Admin-toggled platform flags — feature switches and per-language availability — keyed
    by a stable string. The catalogue (keys, labels, groups, defaults) lives in
    app/services/platform_flags.py; this table only stores the on/off state. The student app
    reads the resolved set via the public /content/config endpoint, so a disabled feature or
    language is actually hidden, not just cosmetically flagged."""
    __tablename__ = "platform_flags"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_by: Mapped[str | None] = mapped_column(String(255), nullable=True)


class AdminRole(Base):
    """An editable admin RBAC role: a named bundle of permission keys. The four built-in
    roles (owner/manager/editor/analyst) are seeded with is_system=True. "owner" is special
    — it is always treated as holding ALL permissions and can never be edited or deleted, so
    no permission edit can lock the platform out of admin management. Custom roles can be
    created, edited, and deleted (when not in use)."""
    __tablename__ = "admin_roles"

    name: Mapped[str] = mapped_column(String(32), primary_key=True)
    label: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    # JSON list of permission keys (see app/services/permissions.py ALL_PERMS).
    permissions_json: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    is_system: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_by: Mapped[str | None] = mapped_column(String(255), nullable=True)


class AdminActivityLog(Base):
    """Append-only audit trail of sensitive admin actions. Actor identity is denormalized
    (email copied in) so the record survives account deletion, and there is intentionally
    no FK or update path. NEVER store passwords, tokens, keys, or raw secrets in `summary`."""
    __tablename__ = "admin_activity_logs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    actor_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    actor_email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    action: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    resource_type: Mapped[str | None] = mapped_column(String(64), nullable=True)
    resource_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    summary: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True, nullable=False
    )
