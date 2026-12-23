"""Update the text of questions that are already in the database.

The boot seeder only inserts new questions; it never rewrites existing ones. This script
applies one reviewed update file from 03-backend/content_updates/ to those rows.

Usage (PowerShell), always look first, then apply:
    cd 03-backend
    $env:DATABASE_URL = "postgresql://..."
    python scripts/update_choices.py content_updates/2026-12-24-n2-reading-choices.json
    python scripts/update_choices.py content_updates/2026-12-24-n2-reading-choices.json --apply
    python scripts/update_choices.py content_updates/2026-12-24-n2-reading-choices.json --undo --apply

Each entry in an update file has `id`, `correct_index` and `options` (every choice, with
old/new and old_explanation/new_explanation). Two more pairs are optional:
    old_prompt / new_prompt                               the question's sentence or passage
    old_question_explanation / new_question_explanation   the main explanation

What makes it safe:
- Without --apply nothing is written. Every change is listed either way.
- Only text changes. Ids, order and the position of the correct choice stay the same, so past
  attempts and scores are not affected. The topic tag is not recalculated.
- A question is updated only if its text matches what the update was written against. If someone
  edited it in the meantime, or its correct choice differs, all of it is skipped and listed.
- Everything happens in one transaction, and running it twice changes nothing.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

SELECT_QUESTION_SQL = "SELECT prompt, explanation FROM questions WHERE id = :qid"
SELECT_OPTIONS_SQL = (
    "SELECT id, text, explanation, is_correct FROM question_options "
    "WHERE question_id = :qid ORDER BY display_order"
)
UPDATE_QUESTION_SQL = "UPDATE questions SET prompt = :prompt, explanation = :explanation WHERE id = :id"
UPDATE_OPTION_SQL = "UPDATE question_options SET text = :text, explanation = :explanation WHERE id = :id"

QUESTION_FIELDS = ("prompt", "question_explanation")
OPTION_KEYS = {"old", "new", "old_explanation", "new_explanation"}
REQUIRED_KEYS = {"id", "correct_index", "options"}
OPTIONAL_KEYS = {f"{side}_{field}" for side in ("old", "new") for field in QUESTION_FIELDS}


def check_updates(updates: list[dict]) -> None:
    """Refuse a malformed file, so a misspelled field cannot be dropped silently."""
    seen: set[str] = set()
    for item in updates:
        qid = item.get("id", "(no id)")
        keys = set(item)
        if keys - REQUIRED_KEYS - OPTIONAL_KEYS or REQUIRED_KEYS - keys:
            raise ValueError(f"{qid}: missing or unknown fields")
        if any((f"old_{f}" in keys) != (f"new_{f}" in keys) for f in QUESTION_FIELDS):
            raise ValueError(f"{qid}: an old_ field needs its new_ field, and the other way round")
        if any(set(o) != OPTION_KEYS for o in item["options"]):
            raise ValueError(f"{qid}: every choice needs {sorted(OPTION_KEYS)}")
        if not item.get("new_prompt", "x").strip() or any(not o["new"].strip() for o in item["options"]):
            raise ValueError(f"{qid}: empty question or choice")
        if qid in seen:
            raise ValueError(f"{qid}: listed twice")
        seen.add(qid)


def apply_updates(execute, updates: list[dict], *, write: bool, undo: bool = False) -> dict[str, list]:
    """Compare every question with the database and update the ones that match.

    `execute(sql, params)` runs one statement and returns its rows (an empty list for UPDATE).
    `changes` in the result lists (question id, field, text before, text after).
    """
    before, after = ("new", "old") if undo else ("old", "new")
    result: dict[str, list] = {
        "updated": [], "already_done": [], "changed_by_hand": [], "missing": [], "changes": []
    }
    for item in updates:
        qid = item["id"]
        question = execute(SELECT_QUESTION_SQL, {"qid": qid})
        rows = execute(SELECT_OPTIONS_SQL, {"qid": qid})
        if not question or not rows:
            result["missing"].append(qid)
            continue

        live_question = [question[0][0], question[0][1] or ""]
        # A field the update does not mention is left alone, whatever it says.
        current_question = [item.get(f"{before}_{f}", live_question[i]) for i, f in enumerate(QUESTION_FIELDS)]
        wanted_question = [item.get(f"{after}_{f}", live_question[i]) for i, f in enumerate(QUESTION_FIELDS)]
        live = [(r[1], r[2] or "") for r in rows]
        current = [(o[before], o[f"{before}_explanation"]) for o in item["options"]]
        wanted = [(o[after], o[f"{after}_explanation"]) for o in item["options"]]
        correct = [i for i, r in enumerate(rows) if r[3]]

        if correct != [item["correct_index"]]:
            result["changed_by_hand"].append(qid)
            continue
        if (live_question, live) == (wanted_question, wanted):
            result["already_done"].append(qid)
            continue
        if (live_question, live) != (current_question, current):
            result["changed_by_hand"].append(qid)
            continue

        for label, have, want in zip(("question", "main explanation"), live_question, wanted_question):
            if have != want:
                result["changes"].append((qid, label, have, want))
        for n, (have, want) in enumerate(zip(live, wanted), start=1):
            for label, old_text, new_text in zip((f"choice {n}", f"choice {n} note"), have, want):
                if old_text != new_text:
                    result["changes"].append((qid, label, old_text, new_text))

        if write:
            if live_question != wanted_question:
                execute(
                    UPDATE_QUESTION_SQL,
                    {"id": qid, "prompt": wanted_question[0], "explanation": wanted_question[1]},
                )
            for row, have, (text, explanation) in zip(rows, live, wanted):
                if have != (text, explanation):
                    execute(UPDATE_OPTION_SQL, {"id": row[0], "text": text, "explanation": explanation})
        result["updated"].append(qid)
    return result


def print_changes(changes: list[tuple[str, str, str, str]]) -> None:
    last = None
    for qid, label, old_text, new_text in changes:
        if qid != last:
            print(f"\n{qid}")
            last = qid
        print(f"  {label}\n    before: {old_text}\n    after:  {new_text}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Update the text of existing questions.")
    parser.add_argument("file", type=Path)
    parser.add_argument("--apply", action="store_true", help="write the changes (default: only list them)")
    parser.add_argument("--undo", action="store_true", help="put the old text back")
    args = parser.parse_args()

    # Windows consoles often default to a code page without Japanese.
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    if not os.getenv("DATABASE_URL"):
        print("ERROR: set DATABASE_URL first.", file=sys.stderr)
        return 1

    updates = json.loads(args.file.read_text(encoding="utf-8"))
    try:
        check_updates(updates)
    except ValueError as exc:
        print(f"ERROR: {args.file.name}: {exc}. Nothing was written.", file=sys.stderr)
        return 1

    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    from sqlalchemy import text

    from app.config import DATABASE_URL
    from app.database import engine

    print(f"Target database: ...@{DATABASE_URL.split('@')[-1]}")

    with engine.begin() as conn:

        def execute(sql: str, params: dict) -> list:
            res = conn.execute(text(sql), params)
            return list(res.fetchall()) if res.returns_rows else []

        result = apply_updates(execute, updates, write=args.apply, undo=args.undo)

    print_changes(result["changes"])
    print(f"\n{'Updated' if args.apply else 'Would update'}: {len(result['updated'])} questions")
    print(f"Already done: {len(result['already_done'])}")
    print(f"Skipped, edited by hand: {', '.join(result['changed_by_hand']) or 'none'}")
    print(f"Skipped, not in the database: {', '.join(result['missing']) or 'none'}")
    if not args.apply:
        print("Nothing was written. Add --apply to write the changes.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
