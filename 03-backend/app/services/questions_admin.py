"""Admin question-bank management: list/search, create, edit, archive, delete, CSV import.

The DB is authoritative for questions and answer keys (see root CLAUDE.md). Admin-authored
questions are written straight to the DB. Correctness of past attempts is preserved on edit
because student_answers.is_correct was stored at grading time, independent of the options;
hard delete is refused for any question already answered (archive instead) so attempt
history is never destroyed.
"""
from __future__ import annotations

import csv
import io

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Question, QuestionOption, StudentAnswer, new_uuid
from app.schemas import (
    CsvImportResult,
    CsvRowError,
    QuestionUpsertRequest,
)
from app.services.attention import clear_doubts
from app.services.audit import record_admin_action

# CSV import: one question per row, up to 4 choices + a correct-letter column.
CSV_COLUMNS = [
    "exam_code",
    "section",
    "topic_tag",
    "prompt",
    "explanation",
    "source",
    "choice_a",
    "choice_b",
    "choice_c",
    "choice_d",
    "correct",
]
_CHOICE_COLS = [("choice_a", "A"), ("choice_b", "B"), ("choice_c", "C"), ("choice_d", "D")]
_ALLOWED_EXAMS = {"JFT", "N5", "N4", "N3", "N2", "N1"}
_ALLOWED_SECTIONS = {"vocabulary", "grammar", "reading", "listening"}


def _one_correct(options) -> bool:
    return sum(1 for o in options if o.is_correct) == 1


def _gen_id(db: Session, exam_code: str, section: str) -> str:
    for _ in range(10):
        candidate = f"{exam_code.lower()}-{section.lower()}-{new_uuid()[:8]}"
        if db.get(Question, candidate) is None:
            return candidate
    return f"{exam_code.lower()}-{new_uuid()}"


def list_questions(
    db: Session,
    *,
    exam: str | None,
    section: str | None,
    status: str,
    q: str | None,
    limit: int,
    offset: int,
) -> tuple[list[Question], int]:
    stmt = select(Question)
    count_stmt = select(func.count()).select_from(Question)

    def _apply(s):
        if exam and exam.upper() != "ALL":
            s = s.where(Question.exam_code == exam.upper())
        if section and section.lower() != "all":
            s = s.where(Question.section == section.lower())
        if status == "active":
            s = s.where(Question.is_active.is_(True))
        elif status == "archived":
            s = s.where(Question.is_active.is_(False))
        if q:
            s = s.where(Question.prompt.ilike(f"%{q.strip()}%"))
        return s

    total = int(db.scalar(_apply(count_stmt)) or 0)
    rows = db.scalars(
        _apply(stmt).order_by(Question.exam_code, Question.section, Question.id)
        .offset(offset)
        .limit(limit)
    ).all()
    return rows, total


def create_question(db: Session, *, actor, data: QuestionUpsertRequest) -> Question:
    if not _one_correct(data.options):
        raise ValueError("Exactly one option must be marked correct")
    qid = (data.id or "").strip() or _gen_id(db, data.exam_code, data.section)
    if db.get(Question, qid) is not None:
        raise ValueError(f"A question with id {qid} already exists")

    question = Question(
        id=qid,
        exam_code=data.exam_code.upper(),
        section=data.section.lower(),
        topic_tag=data.topic_tag or "general",
        prompt=data.prompt,
        explanation=data.explanation or "",
        source=data.source,
        is_active=data.is_active,
        options=[
            QuestionOption(
                display_order=i,
                text=o.text,
                is_correct=o.is_correct,
                explanation=o.explanation,
            )
            for i, o in enumerate(data.options)
        ],
    )
    db.add(question)
    record_admin_action(
        db,
        actor=actor,
        action="question.create",
        resource_type="question",
        resource_id=qid,
        summary=f"Created {data.exam_code.upper()}/{data.section.lower()} question {qid}",
    )
    db.commit()
    db.refresh(question)
    return question


def update_question(db: Session, *, actor, question_id: str, data: QuestionUpsertRequest) -> Question:
    question = db.get(Question, question_id)
    if question is None:
        raise ValueError("No question with that id")
    if not _one_correct(data.options):
        raise ValueError("Exactly one option must be marked correct")

    question.exam_code = data.exam_code.upper()
    question.section = data.section.lower()
    question.topic_tag = data.topic_tag or "general"
    question.prompt = data.prompt
    question.explanation = data.explanation or ""
    question.source = data.source
    question.is_active = data.is_active
    # Replace options. Past grading survives via student_answers.is_correct (stored at
    # answer time); only the selected_option_id pointer may null out (FK SET NULL).
    question.options.clear()
    db.flush()
    for i, o in enumerate(data.options):
        question.options.append(
            QuestionOption(
                display_order=i,
                text=o.text,
                is_correct=o.is_correct,
                explanation=o.explanation,
            )
        )
    record_admin_action(
        db,
        actor=actor,
        action="question.update",
        resource_type="question",
        resource_id=question_id,
        summary=f"Edited question {question_id}",
    )
    clear_doubts(db, question_id)
    db.commit()
    db.refresh(question)
    return question


def set_question_active(db: Session, *, actor, question_id: str, is_active: bool) -> Question:
    question = db.get(Question, question_id)
    if question is None:
        raise ValueError("No question with that id")
    question.is_active = is_active
    record_admin_action(
        db,
        actor=actor,
        action="question.archive" if not is_active else "question.unarchive",
        resource_type="question",
        resource_id=question_id,
        summary=f"{'Archived' if not is_active else 'Unarchived'} question {question_id}",
    )
    db.commit()
    db.refresh(question)
    return question


def delete_question(db: Session, *, actor, question_id: str) -> None:
    question = db.get(Question, question_id)
    if question is None:
        raise ValueError("No question with that id")
    answered = db.scalar(
        select(func.count())
        .select_from(StudentAnswer)
        .where(StudentAnswer.question_id == question_id)
    )
    if answered:
        raise ValueError(
            "This question has been answered in attempts — archive it instead of deleting "
            "so attempt history is preserved."
        )
    record_admin_action(
        db,
        actor=actor,
        action="question.delete",
        resource_type="question",
        resource_id=question_id,
        summary=f"Deleted unused question {question_id}",
    )
    db.delete(question)
    db.commit()


def csv_template() -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(CSV_COLUMNS)
    writer.writerow(
        [
            "N4", "vocabulary", "greetings",
            "____は何ですか。", "'これ' means 'this'.", "sample",
            "これ", "それ", "あれ", "どれ", "A",
        ]
    )
    return buf.getvalue()


def import_csv(db: Session, *, actor, csv_text: str, commit: bool) -> CsvImportResult:
    """Validate a CSV upload row-by-row (headers, required fields, >=2 choices, a valid
    correct letter, duplicate ids within the file). On commit, writes all valid rows in a
    single transaction — if ANY row errors, nothing is written (no partial/overwrite)."""
    reader = csv.DictReader(io.StringIO(csv_text))
    missing_headers = [c for c in ("exam_code", "section", "prompt", "correct") if c not in (reader.fieldnames or [])]
    errors: list[CsvRowError] = []
    if missing_headers:
        return CsvImportResult(
            total_rows=0,
            valid_rows=0,
            error_rows=0,
            errors=[CsvRowError(row=0, errors=[f"Missing required columns: {', '.join(missing_headers)}"])],
            duplicate_ids=[],
            committed=False,
            imported=0,
        )

    rows = list(reader)
    seen_prompts: set[str] = set()
    duplicate_ids: list[str] = []
    prepared: list[dict] = []

    for idx, raw in enumerate(rows, start=2):  # row 1 is the header
        row_errors: list[str] = []
        exam_code = (raw.get("exam_code") or "").strip().upper()
        section = (raw.get("section") or "").strip().lower()
        prompt = (raw.get("prompt") or "").strip()
        correct = (raw.get("correct") or "").strip().upper()

        if not exam_code:
            row_errors.append("exam_code is required")
        elif exam_code not in _ALLOWED_EXAMS:
            row_errors.append(f"exam_code must be one of: {', '.join(sorted(_ALLOWED_EXAMS))}")
        if not section:
            row_errors.append("section is required")
        elif section not in _ALLOWED_SECTIONS:
            row_errors.append(f"section must be one of: {', '.join(sorted(_ALLOWED_SECTIONS))}")
        if not prompt:
            row_errors.append("prompt is required")

        choices = [(letter, (raw.get(col) or "").strip()) for col, letter in _CHOICE_COLS]
        present = [(letter, text) for letter, text in choices if text]
        if len(present) < 2:
            row_errors.append("at least 2 choices (choice_a..choice_d) are required")
        if correct not in {letter for letter, _ in present}:
            row_errors.append("'correct' must be a letter (A-D) pointing to a non-empty choice")

        dup_key = f"{exam_code}|{section}|{prompt}"
        if prompt and dup_key in seen_prompts:
            duplicate_ids.append(f"row {idx}")
            row_errors.append("duplicate of an earlier row in this file")
        seen_prompts.add(dup_key)

        if row_errors:
            errors.append(CsvRowError(row=idx, errors=row_errors))
        else:
            prepared.append(
                {
                    "exam_code": exam_code,
                    "section": section,
                    "topic_tag": (raw.get("topic_tag") or "general").strip() or "general",
                    "prompt": prompt,
                    "explanation": (raw.get("explanation") or "").strip(),
                    "source": (raw.get("source") or "").strip() or None,
                    "options": [
                        {"text": text, "is_correct": letter == correct}
                        for letter, text in present
                    ],
                }
            )

    imported = 0
    committed = False
    if commit and not errors:
        for p in prepared:
            qid = _gen_id(db, p["exam_code"], p["section"])
            db.add(
                Question(
                    id=qid,
                    exam_code=p["exam_code"],
                    section=p["section"],
                    topic_tag=p["topic_tag"],
                    prompt=p["prompt"],
                    explanation=p["explanation"],
                    source=p["source"],
                    is_active=True,
                    options=[
                        QuestionOption(
                            display_order=i,
                            text=o["text"],
                            is_correct=o["is_correct"],
                        )
                        for i, o in enumerate(p["options"])
                    ],
                )
            )
            imported += 1
        record_admin_action(
            db,
            actor=actor,
            action="question.import",
            resource_type="question",
            resource_id=None,
            summary=f"Imported {imported} questions via CSV",
        )
        db.commit()
        committed = True

    return CsvImportResult(
        total_rows=len(rows),
        valid_rows=len(prepared),
        error_rows=len(errors),
        errors=errors[:50],
        duplicate_ids=duplicate_ids,
        committed=committed,
        imported=imported,
    )
