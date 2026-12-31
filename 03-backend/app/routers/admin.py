from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from datetime import timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from fastapi.responses import PlainTextResponse
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    AdminActivityLog,
    Exam,
    ExamAttempt,
    PlatformSettings,
    Question,
    User,
    UserSession,
)
from app.schemas import (
    AddSupportNoteRequest,
    AdminActivityLogItem,
    AdminActivityLogPage,
    AdminAnalytics,
    AdminIdentity,
    AdminLearningAnalytics,
    AdminMockOverview,
    AdminOverview,
    AdminOverviewExamCount,
    AdminStudentAnswerItem,
    AdminStudentAnswerPage,
    AdminStudentPage,
    AdminUserItem,
    AdminMfaResponse,
    AdminMfaRevealRequest,
    AdminQuestionDetail,
    AdminQuestionListItem,
    AdminQuestionPage,
    AdminRoleInfo,
    AppLogItem,
    AppLogPage,
    AdminRolesCatalog,
    AnnouncementItem,
    AnnouncementUpsertRequest,
    AttemptResultResponse,
    AttentionItem,
    CloseMockRequest,
    ArchiveQuestionRequest,
    CreateRoleRequest,
    CsvImportRequest,
    CsvImportResult,
    GrantAdminResponse,
    MissedQuestionDetail,
    PageContentItem,
    PublicAnnouncement,
    PlatformFlagItem,
    PlatformFlagsResponse,
    PlatformSettingsResponse,
    SetFlagRequest,
    QuestionDoubt,
    QuestionUpsertRequest,
    ResetPasswordResponse,
    SetAdminRoleRequest,
    SetPublishedRequest,
    SetUserActiveRequest,
    StudentActivityResponse,
    StudentSupportInfo,
    SupportEmailRequest,
    TutorUsage,
    UpdatePageContentRequest,
    UpdatePlatformSettingsRequest,
    UpdateRoleRequest,
    UpdateUserProfileRequest,
)
from app.services.admin import (
    grant_admin,
    reset_student_password,
    revoke_admin,
    set_admin_role,
    set_user_active,
    update_user_profile,
)
from app.services import permissions as perms
from app.services import roles as roles_service
from app.services.admin_analytics import build_analytics
from app.services.learning_analytics import build_learning_analytics, build_missed_question
from app.services.mock_admin import build_mock_overview
from app.services.attention import (
    build_attention,
    build_tutor_usage,
    clear_doubts,
    list_doubts,
)
from app.services.announcements import (
    create_announcement,
    delete_announcement,
    list_active,
    list_announcements,
    set_published,
    update_announcement,
)
from app.services.page_content import (
    PAGE_CONTENT_KEYS,
    list_page_content,
    update_page_content,
)
from app.services import platform_flags, support
from app.services.audit import record_admin_action
from app.services.app_logs import list_app_logs
from app.services.auth import get_current_admin, utcnow
from app.services.student_activity import build_student_activity
from app.services.exam_engine import build_result_response
from app.services.student_answers import (
    AnswerGroup,
    build_recent_answers,
    build_student_answers,
)
from app.services.student_roster import (
    ACTIVE_NOW,
    StudentGroup,
    build_student_page,
    count_students,
    last_active,
)
from app.services.questions_admin import (
    create_question,
    csv_template,
    delete_question,
    import_csv,
    list_questions,
    set_question_active,
    update_question,
)
from app.services.settings import get_or_create_settings, tutor_limits, update_settings
from app.services.totp import provisioning_uri, verify_totp


def _as_utc(dt):
    """Normalize naive (SQLite) and aware (Postgres) datetimes to UTC-aware for safe
    comparison, matching the approach used across the admin + auth layers."""
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)

# Every route here is gated by get_current_admin, which re-reads role + is_active from
# the DB per request (immediate effect of suspension/demotion) and requires a Bearer
# token in the Authorization header (CSRF-safe; cookie-only requests are rejected).
# Frontend route protection is cosmetic — this dependency is the real boundary.
router = APIRouter(
    prefix="/api/v1/admin",
    tags=["admin"],
    dependencies=[Depends(get_current_admin)],
)


def _require_user_target_permission(admin: User, db: Session, target_id: str) -> None:
    """Acting on another ADMIN account (suspend/rename) needs admins.manage; acting on a
    student needs users.manage. Unknown target falls back to the stricter student check."""
    target = db.get(User, target_id)
    if target is not None and target.role == "admin":
        perms.require(db, admin, perms.PERM_ADMINS)
    else:
        perms.require(db, admin, perms.PERM_USERS)


@router.get("/me", response_model=AdminIdentity)
def admin_me(
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> AdminIdentity:
    """Identity probe for the admin console — also the canary that authorization,
    DB re-check, and MFA-gated sessions all work end to end."""
    return AdminIdentity(
        id=admin.id,
        email=admin.email,
        display_name=admin.display_name,
        role=admin.role,
        admin_role=perms.effective_role(admin),
        permissions=sorted(perms.permissions_for(db, admin)),
    )


@router.get("/overview", response_model=AdminOverview)
def overview(db: Session = Depends(get_db)) -> AdminOverview:
    """Real-data summary for the admin Overview card grid. Counts come from the live
    tables; no metric is invented. If a table is empty the value is simply 0."""
    now = utcnow()

    students = count_students(db)
    total_admins = db.scalar(
        select(func.count()).select_from(User).where(User.role == "admin")
    ) or 0
    total_questions = db.scalar(
        select(func.count()).select_from(Question).where(Question.is_active.is_(True))
    ) or 0
    total_exams = db.scalar(select(func.count()).select_from(Exam)) or 0
    attempts_total = db.scalar(select(func.count()).select_from(ExamAttempt)) or 0

    # Compared in Python so SQLite (naive) and Postgres (aware) behave identically.
    cutoff = now - timedelta(days=7)
    attempt_times = db.scalars(select(ExamAttempt.started_at)).all()
    attempts_last_7d = sum(1 for t in attempt_times if _as_utc(t) > cutoff)

    rows = db.execute(
        select(Question.exam_code, func.count())
        .where(Question.is_active.is_(True))
        .group_by(Question.exam_code)
    ).all()
    questions_by_exam = [
        AdminOverviewExamCount(exam_code=code, questions=count)
        for code, count in sorted(rows)
    ]

    return AdminOverview(
        total_students=students.all,
        total_admins=total_admins,
        active_now=students.active_now,
        studied_today=students.studied_today,
        quiet_students=students.quiet,
        total_questions=total_questions,
        total_exams=total_exams,
        attempts_total=attempts_total,
        attempts_last_7d=attempts_last_7d,
        questions_by_exam=questions_by_exam,
        generated_at=now,
    )


@router.get("/students", response_model=AdminStudentPage)
def students(
    db: Session = Depends(get_db),
    q: str = Query(default="", max_length=120),
    group: StudentGroup = Query(default="all"),
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> AdminStudentPage:
    """One page of students with last study time, this week's work, weakest section and
    newest mock. Quiet students come first."""
    return build_student_page(db, q=q, group=group, limit=limit, offset=offset)


@router.get("/recent-answers", response_model=list[AdminStudentAnswerItem])
def recent_answers(
    db: Session = Depends(get_db),
    limit: int = Query(default=8, ge=1, le=50),
) -> list[AdminStudentAnswerItem]:
    """The newest answers across all students: who answered what, and was it right."""
    return build_recent_answers(db, limit)


def _settings_response(row: PlatformSettings) -> PlatformSettingsResponse:
    daily, budget = tutor_limits(row)
    values = {c.key: getattr(row, c.key) for c in PlatformSettings.__table__.columns}
    return PlatformSettingsResponse(
        **{**values, "tutor_daily_limit": daily, "tutor_monthly_budget_usd": budget}
    )


@router.get("/attention", response_model=list[AttentionItem])
def attention(db: Session = Depends(get_db)) -> list[AttentionItem]:
    """What needs an admin right now, most urgent first. Empty when all is well."""
    return build_attention(db)


@router.get("/tutor-usage", response_model=TutorUsage)
def tutor_usage(db: Session = Depends(get_db)) -> TutorUsage:
    return build_tutor_usage(db)


@router.get("/settings", response_model=PlatformSettingsResponse)
def read_settings(db: Session = Depends(get_db)) -> PlatformSettingsResponse:
    """Current platform settings (auto-creates the defaults row on first read)."""
    row = get_or_create_settings(db)
    db.commit()
    return _settings_response(row)


@router.put("/settings", response_model=PlatformSettingsResponse)
def write_settings(
    payload: UpdatePlatformSettingsRequest,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> PlatformSettingsResponse:
    """Apply a partial settings update. Only supplied fields change; the diff is written
    to the append-only admin audit log. Validation (lengths, allowed languages, no stray
    keys) happens at the schema layer before anything touches the DB."""
    perms.require(db, admin, perms.PERM_SETTINGS)
    return _settings_response(
        update_settings(db, changes=payload.model_dump(exclude_unset=True), actor=admin)
    )


@router.post("/users/{user_id}/grant-admin", response_model=GrantAdminResponse)
def grant_admin_route(
    user_id: str,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> GrantAdminResponse:
    """Promote an existing account to admin. Returns a one-time TOTP enrolment secret +
    otpauth URI for the new admin's authenticator. Only admins can call this (router-level
    dependency); the action is audit-logged."""
    perms.require(db, admin, perms.PERM_ADMINS)
    try:
        target, secret, uri = grant_admin(db, actor=admin, target_id=user_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return GrantAdminResponse(email=target.email, mfa_secret=secret, otpauth_uri=uri)


@router.post("/users/{user_id}/revoke-admin")
def revoke_admin_route(
    user_id: str,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    """Demote an admin back to student. Cannot revoke yourself or the last active admin."""
    perms.require(db, admin, perms.PERM_ADMINS)
    try:
        revoke_admin(db, actor=admin, target_id=user_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"ok": True}


@router.post("/users/{user_id}/status")
def user_set_status(
    user_id: str,
    payload: SetUserActiveRequest,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    """Suspend or re-activate an account. Can't change your own; can't suspend the last
    active admin. Suspending revokes the account's live sessions immediately."""
    _require_user_target_permission(admin, db, user_id)
    try:
        set_user_active(db, actor=admin, target_id=user_id, is_active=payload.is_active)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"ok": True}


@router.post("/users/{user_id}/reset-password", response_model=ResetPasswordResponse)
def user_reset_password(
    user_id: str,
    response: Response,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> ResetPasswordResponse:
    """Give a student who forgot their password a new one. Returned once; signs the student
    out everywhere. Admin accounts are refused."""
    _require_user_target_permission(admin, db, user_id)
    try:
        target, password = reset_student_password(db, actor=admin, target_id=user_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    response.headers["Cache-Control"] = "no-store"
    return ResetPasswordResponse(email=target.email, temporary_password=password)


def _roles_catalog(db: Session) -> AdminRolesCatalog:
    in_use = roles_service.role_in_use_counts(db)
    roles = []
    for r in roles_service.list_roles(db):
        # Owner is always reported as full-access regardless of its stored row.
        perm_list = (
            sorted(perms.ALL_PERMS)
            if r.name == perms.OWNER_ROLE
            else sorted(p for p in r.permissions_json if p in perms.ALL_PERMS)
        )
        roles.append(
            AdminRoleInfo(
                role=r.name,
                label=r.label,
                permissions=perm_list,
                is_system=r.is_system,
                in_use=in_use.get(r.name, 0),
            )
        )
    return AdminRolesCatalog(
        roles=roles,
        all_permissions=sorted(perms.ALL_PERMS),
        permission_labels=dict(perms.PERM_LABELS),
    )


@router.get("/roles", response_model=AdminRolesCatalog)
def roles_catalog(db: Session = Depends(get_db)) -> AdminRolesCatalog:
    """The editable RBAC role catalogue for the admin UI. Any admin may read it; creating,
    editing, or deleting roles (and assigning them) needs admins.manage."""
    return _roles_catalog(db)


@router.post("/roles", response_model=AdminRolesCatalog)
def role_create(
    payload: CreateRoleRequest,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> AdminRolesCatalog:
    """Create a custom role. Returns the full refreshed catalogue."""
    perms.require(db, admin, perms.PERM_ADMINS)
    try:
        roles_service.create_role(
            db, actor=admin, name=payload.name, label=payload.label, permissions=payload.permissions
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return _roles_catalog(db)


@router.put("/roles/{name}", response_model=AdminRolesCatalog)
def role_update(
    name: str,
    payload: UpdateRoleRequest,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> AdminRolesCatalog:
    """Edit a role's permissions (and optionally its label). The owner role is locked."""
    perms.require(db, admin, perms.PERM_ADMINS)
    try:
        roles_service.update_role(
            db, actor=admin, name=name, permissions=payload.permissions, label=payload.label
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return _roles_catalog(db)


@router.delete("/roles/{name}", response_model=AdminRolesCatalog)
def role_delete(
    name: str,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> AdminRolesCatalog:
    """Delete a custom role (built-in or in-use roles are refused)."""
    perms.require(db, admin, perms.PERM_ADMINS)
    try:
        roles_service.delete_role(db, actor=admin, name=name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return _roles_catalog(db)


@router.post("/users/{user_id}/admin-role")
def user_set_admin_role(
    user_id: str,
    payload: SetAdminRoleRequest,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    """Change an admin account's RBAC tier. Requires admins.manage. Can't change your own,
    and the platform must keep at least one owner."""
    perms.require(db, admin, perms.PERM_ADMINS)
    try:
        set_admin_role(db, actor=admin, target_id=user_id, admin_role=payload.admin_role)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"ok": True}


@router.patch("/users/{user_id}")
def user_update_profile(
    user_id: str,
    payload: UpdateUserProfileRequest,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    """Edit an account's display name."""
    _require_user_target_permission(admin, db, user_id)
    try:
        update_user_profile(db, actor=admin, target_id=user_id, display_name=payload.display_name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"ok": True}


@router.get("/questions", response_model=AdminQuestionPage)
def questions_list(
    db: Session = Depends(get_db),
    exam: str | None = Query(default=None),
    section: str | None = Query(default=None),
    status: str = Query(default="all"),
    q: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> AdminQuestionPage:
    """Paginated question bank with exam/section/status/text filters. Shows metadata only
    in the list; the full prompt + answer key come from the detail endpoint."""
    rows, total = list_questions(
        db, exam=exam, section=section, status=status, q=q, limit=limit, offset=offset
    )
    items = [
        AdminQuestionListItem(
            id=r.id,
            exam_code=r.exam_code,
            section=r.section,
            topic_tag=r.topic_tag,
            prompt=r.prompt,
            is_active=r.is_active,
            option_count=len(r.options),
            has_correct=any(o.is_correct for o in r.options),
        )
        for r in rows
    ]
    return AdminQuestionPage(items=items, total=total)


@router.get("/questions/import/template", response_class=PlainTextResponse)
def questions_import_template() -> str:
    """Downloadable CSV template matching the importer's expected columns."""
    return csv_template()


@router.post("/questions/import", response_model=CsvImportResult)
def questions_import(
    payload: CsvImportRequest,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> CsvImportResult:
    """Validate (and optionally commit) a CSV upload. With commit=false returns a dry-run
    report (row-level errors + duplicates). With commit=true, writes all rows in one
    transaction only if there are zero errors — a failed import never partially writes."""
    perms.require(db, admin, perms.PERM_QUESTIONS)
    return import_csv(db, actor=admin, csv_text=payload.csv_text, commit=payload.commit)


@router.get("/questions/doubts", response_model=list[QuestionDoubt])
def question_doubts(db: Session = Depends(get_db)) -> list[QuestionDoubt]:
    """Questions whose answer key Ask Manabi AI thinks may be wrong."""
    return list_doubts(db)


@router.post("/questions/{question_id}/doubts/dismiss")
def question_doubts_dismiss(
    question_id: str,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    """The question was checked and is right."""
    perms.require(db, admin, perms.PERM_QUESTIONS)
    if clear_doubts(db, question_id):
        record_admin_action(
            db, actor=admin, action="question.doubt_dismiss", resource_type="question",
            resource_id=question_id, summary=f"Checked question {question_id}: it is right",
        )
    db.commit()
    return {"ok": True}


@router.get("/questions/{question_id}", response_model=AdminQuestionDetail)
def question_detail(question_id: str, db: Session = Depends(get_db)) -> AdminQuestionDetail:
    from app.models import Question

    question = db.get(Question, question_id)
    if question is None:
        raise HTTPException(status_code=404, detail="No question with that id")
    return AdminQuestionDetail.model_validate(question)


@router.post("/questions", response_model=AdminQuestionDetail)
def question_create(
    payload: QuestionUpsertRequest,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> AdminQuestionDetail:
    perms.require(db, admin, perms.PERM_QUESTIONS)
    try:
        question = create_question(db, actor=admin, data=payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return AdminQuestionDetail.model_validate(question)


@router.put("/questions/{question_id}", response_model=AdminQuestionDetail)
def question_update(
    question_id: str,
    payload: QuestionUpsertRequest,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> AdminQuestionDetail:
    perms.require(db, admin, perms.PERM_QUESTIONS)
    try:
        question = update_question(db, actor=admin, question_id=question_id, data=payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return AdminQuestionDetail.model_validate(question)


@router.post("/questions/{question_id}/archive", response_model=AdminQuestionDetail)
def question_archive(
    question_id: str,
    payload: ArchiveQuestionRequest,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> AdminQuestionDetail:
    perms.require(db, admin, perms.PERM_QUESTIONS)
    try:
        question = set_question_active(
            db, actor=admin, question_id=question_id, is_active=payload.is_active
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return AdminQuestionDetail.model_validate(question)


@router.delete("/questions/{question_id}")
def question_delete(
    question_id: str,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    perms.require(db, admin, perms.PERM_QUESTIONS)
    try:
        delete_question(db, actor=admin, question_id=question_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"ok": True}


@router.get("/activity-logs", response_model=AdminActivityLogPage)
def list_activity_logs(
    db: Session = Depends(get_db),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    action: str | None = Query(default=None),
    q: str | None = Query(default=None),
) -> AdminActivityLogPage:
    """Paginated, filterable view of the append-only admin audit trail (newest first).
    Never returns unbounded history — capped at 200 rows/page. `q` matches actor email or
    the safe summary text; `action` filters by exact action key."""
    base = select(AdminActivityLog)
    count_q = select(func.count()).select_from(AdminActivityLog)

    if action:
        base = base.where(AdminActivityLog.action == action)
        count_q = count_q.where(AdminActivityLog.action == action)
    if q:
        like = f"%{q.strip()}%"
        cond = or_(
            AdminActivityLog.actor_email.ilike(like),
            AdminActivityLog.summary.ilike(like),
        )
        base = base.where(cond)
        count_q = count_q.where(cond)

    total = db.scalar(count_q) or 0
    rows = db.scalars(
        base.order_by(AdminActivityLog.created_at.desc()).offset(offset).limit(limit)
    ).all()
    return AdminActivityLogPage(
        items=[AdminActivityLogItem.model_validate(r) for r in rows],
        total=total,
    )


@router.get("/announcements", response_model=list[AnnouncementItem])
def announcements_list(db: Session = Depends(get_db)) -> list[AnnouncementItem]:
    """Every announcement, drafts included, newest first (admin view)."""
    return [AnnouncementItem.model_validate(a) for a in list_announcements(db)]


@router.get("/notifications", response_model=list[PublicAnnouncement])
def admin_notifications(db: Session = Depends(get_db)) -> list[PublicAnnouncement]:
    """What the bell in the admin console shows: live announcements for admins or everyone."""
    return [PublicAnnouncement.model_validate(a) for a in list_active(db, reader="admins")]


@router.post("/announcements", response_model=AnnouncementItem)
def announcement_create(
    payload: AnnouncementUpsertRequest,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> AnnouncementItem:
    perms.require(db, admin, perms.PERM_CONTENT)
    try:
        row = create_announcement(db, actor=admin, data=payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return AnnouncementItem.model_validate(row)


@router.put("/announcements/{announcement_id}", response_model=AnnouncementItem)
def announcement_update(
    announcement_id: str,
    payload: AnnouncementUpsertRequest,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> AnnouncementItem:
    perms.require(db, admin, perms.PERM_CONTENT)
    try:
        row = update_announcement(
            db, actor=admin, announcement_id=announcement_id, data=payload
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    return AnnouncementItem.model_validate(row)


@router.post("/announcements/{announcement_id}/publish", response_model=AnnouncementItem)
def announcement_set_published(
    announcement_id: str,
    payload: SetPublishedRequest,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> AnnouncementItem:
    perms.require(db, admin, perms.PERM_CONTENT)
    try:
        row = set_published(
            db, actor=admin, announcement_id=announcement_id, is_published=payload.is_published
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    return AnnouncementItem.model_validate(row)


@router.delete("/announcements/{announcement_id}")
def announcement_delete(
    announcement_id: str,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    perms.require(db, admin, perms.PERM_CONTENT)
    try:
        delete_announcement(db, actor=admin, announcement_id=announcement_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    return {"ok": True}


@router.get("/page-content", response_model=list[PageContentItem])
def page_content_list(db: Session = Depends(get_db)) -> list[PageContentItem]:
    """The full catalogue of editable copy keys with current values."""
    return [PageContentItem.model_validate(p) for p in list_page_content(db)]


@router.put("/page-content/{key:path}", response_model=PageContentItem)
def page_content_update(
    key: str,
    payload: UpdatePageContentRequest,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> PageContentItem:
    perms.require(db, admin, perms.PERM_CONTENT)
    if key not in PAGE_CONTENT_KEYS:
        raise HTTPException(status_code=404, detail="Unknown page content key")
    try:
        row = update_page_content(db, actor=admin, key=key, value=payload.value)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return PageContentItem.model_validate(row)


@router.get("/app-logs", response_model=AppLogPage)
def app_logs(
    db: Session = Depends(get_db),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    level: str | None = Query(default=None),
) -> AppLogPage:
    """Recent server errors (5xx + unhandled exceptions), newest first. Capped history —
    the capture layer prunes to a bounded size. Routine 4xx client errors are not logged."""
    rows, total = list_app_logs(db, limit=limit, offset=offset, level=level)
    return AppLogPage(items=[AppLogItem.model_validate(r) for r in rows], total=total)


@router.get("/platform-flags", response_model=PlatformFlagsResponse)
def platform_flags_list(db: Session = Depends(get_db)) -> PlatformFlagsResponse:
    """Full flag catalogue (feature switches + language availability) with current state."""
    state = platform_flags.get_flag_map(db)
    return PlatformFlagsResponse(
        flags=[
            PlatformFlagItem(
                key=f.key,
                label=f.label,
                group=f.group,
                enabled=state.get(f.key, f.default),
                description=f.description,
            )
            for f in platform_flags.CATALOGUE
        ]
    )


@router.put("/platform-flags/{key}", response_model=PlatformFlagsResponse)
def platform_flag_set(
    key: str,
    payload: SetFlagRequest,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> PlatformFlagsResponse:
    """Toggle a flag. Requires settings.manage. Guards: you can't disable the default
    interface language, nor disable the last remaining language."""
    perms.require(db, admin, perms.PERM_SETTINGS)
    # Language-disable guards.
    if not payload.enabled and key.startswith(platform_flags.LANG_PREFIX):
        code = key[len(platform_flags.LANG_PREFIX):]
        settings = get_or_create_settings(db)
        db.commit()
        if code == settings.default_language:
            raise HTTPException(
                status_code=400,
                detail="Can't disable the default interface language — change the default first.",
            )
        remaining = [c for c in platform_flags.enabled_languages(db) if c != code]
        if not remaining:
            raise HTTPException(status_code=400, detail="At least one language must stay enabled.")
    try:
        platform_flags.set_flag(db, actor=admin, key=key, enabled=payload.enabled)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    return platform_flags_list(db)


@router.get("/analytics", response_model=AdminAnalytics)
def analytics(
    db: Session = Depends(get_db),
    days: int = Query(default=30, ge=1, le=365),
) -> AdminAnalytics:
    """Aggregate usage analytics for the trailing `days` window. Registered-student data
    only — see AdminAnalytics docstring for why guest usage isn't reported."""
    return build_analytics(db, days)


@router.get("/learning-analytics", response_model=AdminLearningAnalytics)
def learning_analytics(
    db: Session = Depends(get_db),
    days: int = Query(default=30, ge=1, le=365),
) -> AdminLearningAnalytics:
    """Cross-student learning outcomes for the trailing `days` window: weakest sections,
    most missed questions, day-by-day accuracy and mock results. Aggregates only."""
    return build_learning_analytics(db, days)


@router.get("/learning-analytics/questions/{question_id}", response_model=MissedQuestionDetail)
def missed_question(
    question_id: str,
    db: Session = Depends(get_db),
    days: int = Query(default=30, ge=1, le=365),
) -> MissedQuestionDetail:
    """One question in full and how often students picked each choice in mocks."""
    detail = build_missed_question(db, question_id, days)
    if detail is None:
        raise HTTPException(status_code=404, detail="No question with that id")
    return detail


@router.get("/mock-exams", response_model=AdminMockOverview)
def mock_overview(
    db: Session = Depends(get_db),
    days: int = Query(default=30, ge=1, le=365),
) -> AdminMockOverview:
    """Per-exam mock attempt/completion/pass aggregates plus recent attempts for the
    trailing `days` window."""
    return build_mock_overview(db, days)


@router.post("/me/mfa", response_model=AdminMfaResponse)
def my_mfa(
    payload: AdminMfaRevealRequest,
    admin: User = Depends(get_current_admin),
) -> AdminMfaResponse:
    """The current admin's own authenticator-enrolment details (QR + manual key). Self-only
    via get_current_admin. Requires STEP-UP re-auth: a valid current TOTP code must be sent
    in the body, so merely holding the bearer token (e.g. stolen via XSS) is not enough to
    exfiltrate the TOTP seed — the caller must also physically possess the authenticator."""
    if not admin.mfa_secret:
        raise HTTPException(status_code=400, detail="This account has no MFA secret set.")
    if not verify_totp(admin.mfa_secret, payload.mfa_code):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Enter your current 6-digit authenticator code to reveal your setup key.",
        )
    return AdminMfaResponse(
        email=admin.email,
        mfa_secret=admin.mfa_secret,
        otpauth_uri=provisioning_uri(admin.mfa_secret, admin.email),
    )


@router.get("/users", response_model=list[AdminUserItem])
def list_users(db: Session = Depends(get_db)) -> list[AdminUserItem]:
    """Read-only roster for the admin console: every account with its role, status, and
    login activity (newest sign-ups first). Password and session-token hashes are never
    returned. Login stats are derived from the sessions table in Python so the comparison
    is timezone-safe across SQLite (naive) and Postgres (aware)."""
    users = db.scalars(select(User).order_by(User.created_at.desc())).all()
    sessions = db.scalars(select(UserSession)).all()
    now = utcnow()
    active_at = last_active(db)

    by_user: dict[str, list[UserSession]] = {}
    for s in sessions:
        by_user.setdefault(s.user_id, []).append(s)

    def _as_utc(dt):
        return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)

    items: list[AdminUserItem] = []
    for u in users:
        user_sessions = by_user.get(u.id, [])
        last_login = max((s.created_at for s in user_sessions), default=None)
        seen = active_at.get(u.id)
        active = sum(
            1
            for s in user_sessions
            if s.revoked_at is None and _as_utc(s.expires_at) > now
        )
        items.append(
            AdminUserItem(
                id=u.id,
                email=u.email,
                display_name=u.display_name,
                role=u.role,
                is_active=u.is_active,
                created_at=u.created_at,
                last_login_at=last_login,
                last_active_at=seen,
                active_now=seen is not None and now - seen <= ACTIVE_NOW,
                total_logins=len(user_sessions),
                active_sessions=active,
                admin_role=perms.effective_role(u) if u.role == "admin" else None,
            )
        )
    return items


@router.get("/users/{user_id}/activity", response_model=StudentActivityResponse)
def user_activity(
    user_id: str,
    db: Session = Depends(get_db),
    days: int = Query(default=30, ge=1, le=365),
) -> StudentActivityResponse:
    """Read-only per-student drill-down: identity + login activity plus study aggregates
    (per-day answers, per-section accuracy, recent mock attempts) for the trailing `days`
    window. Aggregates only — no raw answer text, no password/session hashes."""
    try:
        return build_student_activity(db, user_id, days)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/users/{user_id}/answers", response_model=AdminStudentAnswerPage)
def user_answers(
    user_id: str,
    db: Session = Depends(get_db),
    group: AnswerGroup = Query(default="all"),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> AdminStudentAnswerPage:
    """Every question this student answered, newest first: right or wrong, how often, and
    the wrong choice they made."""
    if db.get(User, user_id) is None:
        raise HTTPException(status_code=404, detail="No account with that id")
    return build_student_answers(db, user_id, group=group, limit=limit, offset=offset)


@router.get("/users/{user_id}/mocks/{attempt_id}", response_model=AttemptResultResponse)
def user_mock_result(
    user_id: str, attempt_id: str, db: Session = Depends(get_db)
) -> AttemptResultResponse:
    """One finished mock as the student sees it: section scores and every answer."""
    attempt = db.get(ExamAttempt, attempt_id)
    if attempt is None or attempt.user_id != user_id:
        raise HTTPException(status_code=404, detail="No mock with that id for this student")
    if attempt.result is None:
        raise HTTPException(status_code=409, detail="This mock is not finished, so it has no answers to show yet")
    return build_result_response(db, attempt)


@contextmanager
def _support_errors() -> Iterator[None]:
    try:
        yield
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# Unlike the other pages, reading this one needs the permission too: notes are private.
@router.get("/users/{user_id}/support", response_model=StudentSupportInfo)
def support_info(
    user_id: str,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> StudentSupportInfo:
    perms.require(db, admin, perms.PERM_USERS)
    with _support_errors():
        return support.build_support_info(db, user_id)


@router.post("/users/{user_id}/support/notes", response_model=StudentSupportInfo)
def support_add_note(
    user_id: str,
    payload: AddSupportNoteRequest,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> StudentSupportInfo:
    perms.require(db, admin, perms.PERM_USERS)
    with _support_errors():
        support.add_note(db, actor=admin, user_id=user_id, body=payload.body)
        return support.build_support_info(db, user_id)


@router.delete("/users/{user_id}/support/notes/{note_id}", response_model=StudentSupportInfo)
def support_delete_note(
    user_id: str,
    note_id: str,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> StudentSupportInfo:
    perms.require(db, admin, perms.PERM_USERS)
    with _support_errors():
        support.delete_note(db, actor=admin, user_id=user_id, note_id=note_id)
        return support.build_support_info(db, user_id)


@router.post("/users/{user_id}/support/sign-out", response_model=StudentSupportInfo)
def support_sign_out(
    user_id: str,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> StudentSupportInfo:
    perms.require(db, admin, perms.PERM_USERS)
    with _support_errors():
        support.sign_out(db, actor=admin, user_id=user_id)
        return support.build_support_info(db, user_id)


@router.post("/users/{user_id}/support/email", response_model=StudentSupportInfo)
def support_change_email(
    user_id: str,
    payload: SupportEmailRequest,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> StudentSupportInfo:
    perms.require(db, admin, perms.PERM_USERS)
    with _support_errors():
        support.change_email(db, actor=admin, user_id=user_id, email=payload.email)
        return support.build_support_info(db, user_id)


@router.post("/users/{user_id}/support/reset-ai", response_model=StudentSupportInfo)
def support_reset_ai(
    user_id: str,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> StudentSupportInfo:
    perms.require(db, admin, perms.PERM_USERS)
    with _support_errors():
        support.reset_ai_allowance(db, actor=admin, user_id=user_id)
        return support.build_support_info(db, user_id)


@router.post("/users/{user_id}/support/mocks/{attempt_id}/close", response_model=StudentSupportInfo)
def support_close_mock(
    user_id: str,
    attempt_id: str,
    payload: CloseMockRequest,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> StudentSupportInfo:
    perms.require(db, admin, perms.PERM_USERS)
    with _support_errors():
        support.close_mock(
            db, actor=admin, user_id=user_id, attempt_id=attempt_id, grade=payload.grade
        )
        return support.build_support_info(db, user_id)
