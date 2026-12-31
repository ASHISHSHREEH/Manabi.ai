from __future__ import annotations

import random
from collections import Counter
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.models import (
    Exam,
    ExamAttempt,
    ExamResult,
    LearningProgress,
    MistakeBank,
    Question,
    QuestionOption,
    StudentAnswer,
    StudentDailyActivity,
    StudentQuestionProgress,
)
from app.schemas import (
    AttemptQuestionSchema,
    AttemptResultResponse,
    AttemptStateResponse,
    GradedOptionReview,
    GradedQuestionReview,
    PublicOptionSchema,
    ScoreGroupResult,
    SectionScoreResult,
)
from app.services.audio import resolve_audio_url
from app.services.blueprints import SECTION_DISPLAY_NAMES, ExamBlueprint, ScoreGroup, get_blueprint
from app.services.furigana import furigana_for, tested_words
from app.services.mock_paper import Candidate, Seen, distribute_limit, pick_section


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


# An interrupted mock stays resumable for this long after it was first started. Past
# this window the lobby no longer offers a resume and the attempt is treated as
# abandoned — matches the product promise of "save my place for 24h".
RESUME_WINDOW_SEC = 24 * 60 * 60


# How long after time runs out the server grades a mock itself. The app submits at 00:00, so
# this only catches students whose browser was closed or offline at that moment.
OVERDUE_GRACE_SEC = 5 * 60


def _remaining_seconds(attempt: ExamAttempt, now: datetime | None = None) -> int:
    if attempt.status != "in_progress":
        return 0
    # Paused: the countdown is frozen at the value captured when the student left.
    if attempt.paused_remaining_sec is not None:
        return max(0, attempt.paused_remaining_sec)
    current = now or datetime.now(timezone.utc)
    delta = int((_ensure_utc(attempt.expires_at) - current).total_seconds())
    return max(0, delta)


def remaining_seconds(attempt: ExamAttempt, now: datetime | None = None) -> int:
    """Public accessor for an attempt's current clock (frozen if paused, else live)."""
    return _remaining_seconds(attempt, now)


def is_resumable(attempt: ExamAttempt, now: datetime | None = None) -> bool:
    """A live (unsubmitted) attempt the student can pick back up: still in progress,
    inside the 24h window, and with time left on the clock."""
    if attempt.status != "in_progress":
        return False
    current = now or datetime.now(timezone.utc)
    age = (current - _ensure_utc(attempt.started_at)).total_seconds()
    if age > RESUME_WINDOW_SEC:
        return False
    return _remaining_seconds(attempt, current) > 0


def grade_overdue_attempts(db: Session, user_id: str, now: datetime | None = None) -> int:
    """Grade mocks whose time ran out while the student was away, so that their saved
    answers count instead of the exam silently disappearing from the lobby. Mocks older
    than the resume window stay as they are: grading one weeks later would add its
    mistakes to today's activity."""
    current = now or datetime.now(timezone.utc)
    running = db.scalars(
        select(ExamAttempt).where(
            ExamAttempt.user_id == user_id,
            ExamAttempt.status == "in_progress",
            ExamAttempt.paused_remaining_sec.is_(None),
            ExamAttempt.started_at > current - timedelta(seconds=RESUME_WINDOW_SEC),
        )
    ).all()
    overdue = [
        a
        for a in running
        if (current - _ensure_utc(a.expires_at)).total_seconds() > OVERDUE_GRACE_SEC
    ]
    graded = 0
    for attempt in overdue:
        answered = db.scalar(
            select(StudentAnswer.id).where(
                StudentAnswer.attempt_id == attempt.id,
                StudentAnswer.selected_option_id.is_not(None),
            )
        )
        if answered is None:
            abandon_attempt(db, attempt)  # nothing to grade: a 0 would only distort progress
            continue
        submit_attempt(db, attempt=attempt)
        graded += 1
    return graded


def pause_attempt(db: Session, attempt: ExamAttempt) -> ExamAttempt:
    """Freeze the countdown when a student steps away. Idempotent: pausing an already
    paused (or no longer in-progress) attempt is a no-op so a flurry of tab-hide /
    unload events can't drift the clock."""
    if attempt.status != "in_progress" or attempt.paused_remaining_sec is not None:
        return attempt
    attempt.paused_remaining_sec = _remaining_seconds(attempt)
    db.commit()
    db.refresh(attempt)
    return attempt


def resume_attempt(db: Session, attempt: ExamAttempt) -> ExamAttempt:
    """Re-arm the countdown from where it was frozen. Pushes expires_at out by the
    stored remaining so the wall-clock timer picks up exactly where the student left."""
    if attempt.status == "in_progress" and attempt.paused_remaining_sec is not None:
        now = datetime.now(timezone.utc)
        attempt.expires_at = now + timedelta(seconds=max(0, attempt.paused_remaining_sec))
        attempt.paused_remaining_sec = None
        db.commit()
    return attempt


def abandon_attempt(db: Session, attempt: ExamAttempt) -> ExamAttempt:
    """Discard an in-progress attempt without grading it (student chose a fresh start).
    Keeps the row for history/audit but takes it out of the resume flow."""
    if attempt.status == "in_progress":
        attempt.status = "abandoned"
        db.commit()
        db.refresh(attempt)
    return attempt


def _questions_seen(db: Session, user_id: str, exam_code: str) -> Seen:
    """Which questions this student already met, so a new paper can prefer fresh ones."""
    snapshots = db.scalars(
        select(ExamAttempt.question_snapshot_json).where(
            ExamAttempt.user_id == user_id, ExamAttempt.exam_code == exam_code
        )
    ).all()
    practised = db.scalars(
        select(StudentQuestionProgress.question_id).where(
            StudentQuestionProgress.user_id == user_id
        )
    ).all()
    return Seen(
        mock_counts=Counter(item["question_id"] for snap in snapshots for item in snap),
        practised=frozenset(practised),
    )


def start_attempt(
    db: Session,
    *,
    user_id: str,
    exam_code: str,
    mode: str,
    section: str | None = None,
    question_limit: int | None = None,
    rng: random.Random | None = None,
) -> ExamAttempt:
    rand = rng or random.Random()
    bp = get_blueprint(exam_code)
    exam_row = db.get(Exam, bp.code)
    if exam_row is None:
        raise ValueError(f"Exam {bp.code} is not seeded")

    # Plain columns instead of full objects: choosing a paper looks at every question of the
    # level, and building hundreds of objects was most of the work of starting a mock.
    stmt = (
        select(
            Question.id,
            Question.section,
            Question.prompt,
            QuestionOption.id.label("option_id"),
            QuestionOption.text.label("option_text"),
        )
        .outerjoin(QuestionOption, QuestionOption.question_id == Question.id)
        .where(Question.exam_code == bp.code, Question.is_active.is_(True))
        .order_by(Question.id, QuestionOption.display_order)
    )
    if mode == "section":
        if not section:
            raise ValueError("Section name is required for section-based mock exams")
        sec_norm = section.strip().lower()
        stmt = stmt.where(Question.section == sec_norm)
    pool: dict[str, tuple[str, str]] = {}
    options: dict[str, list[tuple[str, str]]] = {}
    for row in db.execute(stmt):
        pool[row.id] = (row.section, row.prompt)
        choices = options.setdefault(row.id, [])
        if row.option_id is not None:
            choices.append((row.option_id, row.option_text))
    if not pool:
        raise ValueError(f"No questions available for {bp.code}" + (f" ({section})" if section else ""))

    by_section: dict[str, list[Candidate]] = {}
    for qid, (q_section, prompt) in pool.items():
        by_section.setdefault(q_section, []).append(
            Candidate(qid, q_section, prompt, tuple(text for _, text in options[qid]))
        )
    available = {sec: len(items) for sec, items in by_section.items()}
    seen = _questions_seen(db, user_id, bp.code)

    if mode == "section":
        sec_norm = (section or "").strip().lower()
        sec_bp = next((s for s in bp.sections if s.section == sec_norm), None)
        target = question_limit or (sec_bp.target_count if sec_bp else 20)
        selected_ids = pick_section(by_section[sec_norm], sec_bp, target, seen, rand)
        base_count = sec_bp.target_count if sec_bp else 20
        base_sec = sec_bp.duration_sec if sec_bp else 20 * 60
        duration_sec = max(180, round(base_sec * len(selected_ids) / max(1, base_count)))
    else:
        # A full paper takes each section's quota, capped by what the bank has. A shortened
        # one spreads the limit so that every section stays represented.
        full = {
            s.section: min(s.target_count, available.get(s.section, 0)) for s in bp.sections
        }
        quotas = (
            full
            if question_limit is None
            else distribute_limit(
                question_limit, [(s.section, s.target_count) for s in bp.sections], available
            )
        )
        selected_ids = []
        for sec_bp in bp.sections:
            count = quotas.get(sec_bp.section, 0)
            if count:
                selected_ids.extend(
                    pick_section(by_section[sec_bp.section], sec_bp, count, seen, rand)
                )

        # Sections the bank cannot fill give up their own minutes, not an average share:
        # an N1 paper without listening keeps the full 110 minutes for the rest.
        full_sec = sum(
            s.duration_sec * full[s.section] / s.target_count for s in bp.sections
        )
        duration_sec = max(
            300, round(full_sec * len(selected_ids) / max(1, sum(full.values())))
        )

    if not selected_ids:
        raise ValueError(f"Unable to sample mock questions for {bp.code}")

    snapshot: list[dict] = []
    for qid in selected_ids:
        opt_ids = [option_id for option_id, _ in options[qid]]
        # Listening audio reads the choices out by number, so their order is fixed.
        if pool[qid][0] != "listening":
            rand.shuffle(opt_ids)
        snapshot.append({"question_id": qid, "option_order": opt_ids})

    now = datetime.now(timezone.utc)
    attempt = ExamAttempt(
        user_id=user_id,
        exam_code=bp.code,
        mode=mode,
        section_filter=section.strip().lower() if mode == "section" and section else None,
        status="in_progress",
        question_snapshot_json=snapshot,
        duration_sec=duration_sec,
        started_at=now,
        expires_at=now + timedelta(seconds=duration_sec),
    )
    db.add(attempt)
    db.commit()
    return attempt


def serialize_attempt_state(db: Session, attempt: ExamAttempt) -> AttemptStateResponse:
    bp = get_blueprint(attempt.exam_code)
    q_ids = [item["question_id"] for item in attempt.question_snapshot_json]
    q_map = {
        q.id: q
        for q in db.scalars(
            select(Question).options(selectinload(Question.options)).where(Question.id.in_(q_ids))
        ).all()
    }
    ans_map = {
        a.question_id: a
        for a in db.scalars(
            select(StudentAnswer).where(StudentAnswer.attempt_id == attempt.id)
        ).all()
    }

    # A question that prints 図書館 with its reading would answer one that asks for that reading.
    tested = tested_words(q_ids)
    items: list[AttemptQuestionSchema] = []
    for idx, entry in enumerate(attempt.question_snapshot_json):
        q = q_map.get(entry["question_id"])
        if q is None:  # deleted by an admin after this mock started
            continue
        opt_by_id = {o.id: o for o in q.options}
        ordered_opts = [
            PublicOptionSchema(
                id=opt_by_id[oid].id,
                text=opt_by_id[oid].text,
                furigana=furigana_for(q.id, opt_by_id[oid].text, hide=tested),
            )
            for oid in entry["option_order"]
            if oid in opt_by_id
        ]
        saved = ans_map.get(q.id)
        items.append(
            AttemptQuestionSchema(
                index=idx,
                question_id=q.id,
                exam_code=q.exam_code,
                section=q.section,
                topic_tag=q.topic_tag,
                prompt=q.prompt,
                prompt_furigana=furigana_for(q.id, q.prompt, hide=tested),
                options=ordered_opts,
                audio_url=resolve_audio_url(q.audio_url),
                selected_option_id=saved.selected_option_id if saved else None,
                marked_for_review=saved.marked_for_review if saved else False,
                time_spent_sec=saved.time_spent_sec if saved else 0,
            )
        )

    return AttemptStateResponse(
        id=attempt.id,
        exam_code=attempt.exam_code,
        exam_name=bp.name,
        mode=attempt.mode,
        section_filter=attempt.section_filter,
        status=attempt.status,
        is_paused=attempt.paused_remaining_sec is not None,
        duration_sec=attempt.duration_sec,
        remaining_sec=_remaining_seconds(attempt),
        started_at=_ensure_utc(attempt.started_at),
        expires_at=_ensure_utc(attempt.expires_at),
        submitted_at=_ensure_utc(attempt.submitted_at) if attempt.submitted_at else None,
        questions=items,
    )


def save_student_answer(
    db: Session,
    *,
    attempt: ExamAttempt,
    question_id: str,
    selected_option_id: str | None,
    marked_for_review: bool,
    time_spent_sec: int,
) -> StudentAnswer:
    if attempt.status != "in_progress":
        raise ValueError("Cannot modify answers after exam submission")

    now_check = datetime.now(timezone.utc)
    if now_check > _ensure_utc(attempt.expires_at) + timedelta(seconds=30):
        raise ValueError("Exam timer has expired")

    snapshot_entry = next(
        (e for e in attempt.question_snapshot_json if e["question_id"] == question_id),
        None,
    )
    if snapshot_entry is None:
        raise KeyError(f"Question {question_id} is not part of attempt {attempt.id}")

    if selected_option_id is not None and selected_option_id not in snapshot_entry["option_order"]:
        raise ValueError("Selected option does not belong to this question")

    existing = db.scalar(
        select(StudentAnswer).where(
            StudentAnswer.attempt_id == attempt.id,
            StudentAnswer.question_id == question_id,
        )
    )
    now = datetime.now(timezone.utc)
    if existing is None:
        existing = StudentAnswer(
            attempt_id=attempt.id,
            question_id=question_id,
            selected_option_id=selected_option_id,
            marked_for_review=marked_for_review,
            time_spent_sec=time_spent_sec,
            answered_at=now,
        )
        db.add(existing)
    else:
        existing.selected_option_id = selected_option_id
        existing.marked_for_review = marked_for_review
        existing.time_spent_sec = max(existing.time_spent_sec, time_spent_sec)
        existing.answered_at = now

    db.commit()
    return existing


def _pass_mark(bp: ExamBlueprint, max_score: int) -> int:
    """The exam's pass mark, scaled down when only part of the exam was tested."""
    return round(bp.pass_total * max_score / bp.max_score)


def _tested_groups(bp: ExamBlueprint, section_stats: dict[str, dict]) -> list[ScoreGroup]:
    return [g for g in bp.score_groups if any(sec in section_stats for sec in g.sections)]


def _score_groups(bp: ExamBlueprint, section_stats: dict[str, dict]) -> list[dict]:
    """Scaled score for each part of the exam that is scored on its own."""
    groups = []
    for spec in _tested_groups(bp, section_stats):
        buckets = [section_stats[sec] for sec in spec.sections if sec in section_stats]
        correct = sum(b["correct"] for b in buckets)
        total = sum(b["total"] for b in buckets)
        scaled = round(correct / total * spec.max_scaled_score)
        groups.append(
            {
                "key": spec.key,
                "label": spec.label,
                "correct": correct,
                "total": total,
                "scaled_score": scaled,
                "max_scaled_score": spec.max_scaled_score,
                "min_scaled_score": spec.min_scaled_score,
                "passed": scaled >= spec.min_scaled_score,
            }
        )
    return groups


def submit_attempt(
    db: Session,
    *,
    attempt: ExamAttempt,
    total_time_sec: int | None = None,
) -> AttemptResultResponse:
    # Idempotent return if already graded
    if attempt.status != "in_progress" and attempt.result is not None:
        return build_result_response(db, attempt)
    if attempt.status != "in_progress":
        raise ValueError("This mock was discarded and can no longer be submitted")

    bp = get_blueprint(attempt.exam_code)
    q_ids = [item["question_id"] for item in attempt.question_snapshot_json]
    q_map = {
        q.id: q
        for q in db.scalars(
            select(Question).options(selectinload(Question.options)).where(Question.id.in_(q_ids))
        ).all()
    }
    ans_map = {
        a.question_id: a
        for a in db.scalars(
            select(StudentAnswer).where(StudentAnswer.attempt_id == attempt.id)
        ).all()
    }

    # Loaded once: a full paper has 100+ questions, and a lookup per question is a round
    # trip to the database each time.
    mistakes = {
        m.question_id: m
        for m in db.scalars(
            select(MistakeBank).where(
                MistakeBank.user_id == attempt.user_id, MistakeBank.question_id.in_(q_ids)
            )
        ).all()
    }
    progress = {
        p.question_id: p
        for p in db.scalars(
            select(StudentQuestionProgress).where(
                StudentQuestionProgress.user_id == attempt.user_id,
                StudentQuestionProgress.question_id.in_(q_ids),
            )
        ).all()
    }

    now = datetime.now(timezone.utc)
    raw_correct = 0
    # A question an admin deleted mid-attempt cannot be graded, so it does not count.
    graded = [q_map[i["question_id"]] for i in attempt.question_snapshot_json if i["question_id"] in q_map]
    raw_total = len(graded)
    section_stats: dict[str, dict] = {}
    topic_misses: Counter[str] = Counter()

    for q in graded:
        correct_opt = next((o for o in q.options if o.is_correct), None)
        saved = ans_map.get(q.id)
        chosen_id = saved.selected_option_id if saved else None
        is_right = bool(chosen_id and correct_opt and chosen_id == correct_opt.id)

        if saved is not None:
            saved.is_correct = is_right
        else:
            saved = StudentAnswer(
                attempt_id=attempt.id,
                question_id=q.id,
                selected_option_id=None,
                marked_for_review=False,
                time_spent_sec=0,
                is_correct=False,
                answered_at=now,
            )
            db.add(saved)
            ans_map[q.id] = saved

        if is_right:
            raw_correct += 1
        else:
            topic_misses[f"{q.section}:{q.topic_tag}"] += 1

        sec_bucket = section_stats.setdefault(
            q.section,
            {"correct": 0, "total": 0, "time_spent_sec": 0},
        )
        sec_bucket["total"] += 1
        sec_bucket["time_spent_sec"] += saved.time_spent_sec
        if is_right:
            sec_bucket["correct"] += 1

        # Upsert MistakeBank for Student Analytics & System 2 AI Tutor
        mistake = mistakes.get(q.id)
        if not is_right:
            if mistake is None:
                db.add(
                    MistakeBank(
                        user_id=attempt.user_id,
                        question_id=q.id,
                        wrong_count=1,
                        consecutive_correct=0,
                        status="active",
                        last_wrong_option_id=chosen_id,
                        last_attempt_id=attempt.id,
                        updated_at=now,
                    )
                )
            else:
                mistake.wrong_count += 1
                mistake.consecutive_correct = 0
                mistake.status = "active"
                mistake.last_wrong_option_id = chosen_id
                mistake.last_attempt_id = attempt.id
                mistake.updated_at = now
        elif mistake is not None:
            mistake.consecutive_correct += 1
            if mistake.consecutive_correct >= 2:
                mistake.status = "resolved"
            mistake.updated_at = now

        # Keep StudentQuestionProgress synchronized once per graded mock item
        date_str = now.strftime("%Y-%m-%d")
        qp = progress.get(q.id)
        if qp is None:
            db.add(
                StudentQuestionProgress(
                    user_id=attempt.user_id,
                    question_id=q.id,
                    times_seen=1,
                    times_correct=1 if is_right else 0,
                    last_seen=date_str,
                    last_correct=is_right,
                    updated_at=now,
                )
            )
        else:
            qp.times_seen += 1
            qp.times_correct += 1 if is_right else 0
            qp.last_seen = date_str
            qp.last_correct = is_right
            qp.updated_at = now

    # Keep StudentDailyActivity updated atomically for this submission
    date_str = now.strftime("%Y-%m-%d")
    da = db.scalar(
        select(StudentDailyActivity).where(
            StudentDailyActivity.user_id == attempt.user_id,
            StudentDailyActivity.date_key == date_str,
        )
    )
    if da is None:
        db.add(
            StudentDailyActivity(
                user_id=attempt.user_id,
                date_key=date_str,
                answered=raw_total,
                correct=raw_correct,
                updated_at=now,
            )
        )
    else:
        da.answered += raw_total
        da.correct += raw_correct
        da.updated_at = now

    # Compute exam-specific section scores and pass evaluation
    section_results: list[dict] = []
    score_groups = _score_groups(bp, section_stats) if attempt.mode == "full" else []
    group_by_section = {
        sec: group
        for group, spec in zip(score_groups, _tested_groups(bp, section_stats))
        for sec in spec.sections
    }

    learning = {
        lp.section: lp
        for lp in db.scalars(
            select(LearningProgress).where(
                LearningProgress.user_id == attempt.user_id,
                LearningProgress.exam_code == attempt.exam_code,
            )
        ).all()
    }
    for sec_key, bucket in section_stats.items():
        sec_bp = next((s for s in bp.sections if s.section == sec_key), None)
        acc = round((bucket["correct"] / bucket["total"]) * 100, 1) if bucket["total"] > 0 else 0.0
        max_scaled = (sec_bp.max_scaled_score if sec_bp and sec_bp.max_scaled_score else 60)
        scaled = round((bucket["correct"] / bucket["total"]) * max_scaled) if bucket["total"] > 0 else 0
        min_req = sec_bp.min_scaled_score if sec_bp else None
        group = group_by_section.get(sec_key)
        if group is not None:
            sec_passed = group["passed"]
        else:
            sec_passed = True if min_req is None else (scaled >= min_req)

        section_results.append(
            {
                "section": sec_key,
                "label": sec_bp.label if sec_bp else SECTION_DISPLAY_NAMES.get(sec_key, sec_key),
                "correct": bucket["correct"],
                "total": bucket["total"],
                "accuracy_pct": acc,
                "scaled_score": scaled,
                "max_scaled_score": max_scaled,
                "min_scaled_score": min_req,
                "section_passed": sec_passed,
                "time_spent_sec": bucket["time_spent_sec"],
                "score_group": group,
            }
        )

        # Upsert LearningProgress
        lp = learning.get(sec_key)
        if lp is None:
            db.add(
                LearningProgress(
                    user_id=attempt.user_id,
                    exam_code=attempt.exam_code,
                    section=sec_key,
                    attempts_count=bucket["total"],
                    correct_count=bucket["correct"],
                    accuracy_pct=acc,
                    updated_at=now,
                )
            )
        else:
            lp.attempts_count += bucket["total"]
            lp.correct_count += bucket["correct"]
            lp.accuracy_pct = round((lp.correct_count / lp.attempts_count) * 100, 1)
            lp.updated_at = now

    overall_acc = round((raw_correct / raw_total) * 100, 1) if raw_total > 0 else 0.0
    if attempt.mode == "section":
        sec_max = section_results[0]["max_scaled_score"] if section_results else 100
        scaled_total = round((raw_correct / raw_total) * sec_max) if raw_total > 0 else 0
        passed = scaled_total >= _pass_mark(bp, sec_max)
        max_total = sec_max
    elif score_groups:
        # JLPT: the total is the sum of the scored parts. A part the bank has no questions for
        # is left out of both the total and the pass mark, never guessed from the others.
        scaled_total = sum(g["scaled_score"] for g in score_groups)
        max_total = sum(g["max_scaled_score"] for g in score_groups)
        passed = scaled_total >= _pass_mark(bp, max_total) and all(
            g["passed"] for g in score_groups
        )
    else:
        scaled_total = round((raw_correct / raw_total) * bp.max_score) if raw_total > 0 else 0
        passed = scaled_total >= bp.pass_total
        max_total = bp.max_score

    weak_sections = [
        s["section"]
        for s in sorted(section_results, key=lambda x: x["accuracy_pct"])
        if s["accuracy_pct"] < 70.0
    ]
    if not weak_sections and section_results:
        lowest = min(section_results, key=lambda x: x["accuracy_pct"])
        if lowest["accuracy_pct"] < 100.0:
            weak_sections = [lowest["section"]]

    weak_topics = [topic for topic, _cnt in topic_misses.most_common(5)]

    elapsed_wall = max(0, int((now - _ensure_utc(attempt.started_at)).total_seconds()))
    final_time = min(attempt.duration_sec, total_time_sec) if total_time_sec is not None else min(attempt.duration_sec, elapsed_wall)

    attempt.status = "submitted"
    attempt.submitted_at = now

    attempt.result = ExamResult(
        raw_correct=raw_correct,
        raw_total=raw_total,
        accuracy_pct=overall_acc,
        scaled_score=scaled_total,
        max_score=max_total,
        passed=passed,
        total_time_sec=final_time,
        section_scores_json=section_results,
        weak_sections_json=weak_sections,
        weak_topics_json=weak_topics,
        created_at=now,
    )
    try:
        db.commit()
    except IntegrityError:
        # The same mock was submitted twice at once (e.g. a retry after a slow response).
        # The other request graded it; show that result instead of an error.
        db.rollback()
        db.refresh(attempt)
        if attempt.result is None:
            raise
        return build_result_response(db, attempt)
    return _result_response(attempt, q_map, ans_map)


def build_result_response(db: Session, attempt: ExamAttempt) -> AttemptResultResponse:
    if attempt.result is None:
        raise ValueError("Attempt has not been submitted yet")

    q_ids = [item["question_id"] for item in attempt.question_snapshot_json]
    q_map = {
        q.id: q
        for q in db.scalars(
            select(Question).options(selectinload(Question.options)).where(Question.id.in_(q_ids))
        ).all()
    }
    ans_map = {
        a.question_id: a
        for a in db.scalars(
            select(StudentAnswer).where(StudentAnswer.attempt_id == attempt.id)
        ).all()
    }
    return _result_response(attempt, q_map, ans_map)


def _result_response(
    attempt: ExamAttempt, q_map: dict[str, Question], ans_map: dict[str, StudentAnswer]
) -> AttemptResultResponse:
    bp = get_blueprint(attempt.exam_code)
    review_items: list[GradedQuestionReview] = []
    for idx, item in enumerate(attempt.question_snapshot_json):
        q = q_map.get(item["question_id"])
        if q is None:
            continue
        opt_by_id = {o.id: o for o in q.options}
        correct_opt = next((o for o in q.options if o.is_correct), q.options[0] if q.options else None)
        saved = ans_map.get(q.id)

        ordered_review_opts = [
            GradedOptionReview(
                id=opt_by_id[oid].id,
                text=opt_by_id[oid].text,
                is_correct=opt_by_id[oid].is_correct,
                explanation=opt_by_id[oid].explanation,
                furigana=furigana_for(q.id, opt_by_id[oid].text),
            )
            for oid in item["option_order"]
            if oid in opt_by_id
        ]

        review_items.append(
            GradedQuestionReview(
                index=idx,
                question_id=q.id,
                exam_code=q.exam_code,
                section=q.section,
                topic_tag=q.topic_tag,
                prompt=q.prompt,
                prompt_furigana=furigana_for(q.id, q.prompt),
                explanation=q.explanation,
                audio_url=resolve_audio_url(q.audio_url),
                selected_option_id=saved.selected_option_id if saved else None,
                correct_option_id=correct_opt.id if correct_opt else "",
                is_correct=bool(saved and saved.is_correct),
                marked_for_review=bool(saved and saved.marked_for_review),
                time_spent_sec=saved.time_spent_sec if saved else 0,
                options=ordered_review_opts,
            )
        )

    res = attempt.result
    # Results graded before the parts were scored separately carry no "score_group".
    score_groups = {
        s["score_group"]["key"]: ScoreGroupResult(**s["score_group"])
        for s in res.section_scores_json
        if s.get("score_group")
    }
    tested = {s["section"] for s in res.section_scores_json}
    untested = [s.label for s in bp.sections if s.section not in tested] if score_groups else []
    return AttemptResultResponse(
        attempt_id=attempt.id,
        exam_code=attempt.exam_code,
        exam_name=bp.name,
        mode=attempt.mode,
        scoring_model=bp.scoring_model,
        raw_correct=res.raw_correct,
        raw_total=res.raw_total,
        accuracy_pct=res.accuracy_pct,
        scaled_score=res.scaled_score,
        max_score=res.max_score,
        pass_total=_pass_mark(bp, res.max_score),
        passed=res.passed,
        pass_rule_summary=bp.pass_rule_summary,
        total_time_sec=res.total_time_sec,
        weak_sections=res.weak_sections_json,
        weak_topics=res.weak_topics_json,
        section_scores=[SectionScoreResult(**s) for s in res.section_scores_json],
        score_groups=list(score_groups.values()),
        untested_sections=untested,
        questions=review_items,
        submitted_at=_ensure_utc(attempt.submitted_at or res.created_at),
    )
