"""Update the choice text of questions that are already in the database.

The boot seeder only inserts new questions; it never rewrites existing ones. This script
applies one reviewed update file from 03-backend/content_updates/ to those rows.

Usage (PowerShell), always look first, then apply:
    cd 03-backend
    $env:DATABASE_URL = "postgresql://..."
    python scripts/update_choices.py content_updates/2026-12-24-n2-reading-choices.json
    python scripts/update_choices.py content_updates/2026-12-24-n2-reading-choices.json --apply
    python scripts/update_choices.py content_updates/2026-12-24-n2-reading-choices.json --undo --apply

What makes it safe:
- Without --apply nothing is written.
- Only choice text and choice explanations change. Ids, order and the correct choice stay the
  same, so past attempts and scores are not affected.
- A question is updated only if its choices match the text the update was written against. If
  someone edited it in the meantime, or its correct choice differs, it is skipped and listed.
- Everything happens in one transaction, and running it twice changes nothing.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

SELECT_SQL = (
    "SELECT id, text, explanation, is_correct FROM question_options "
    "WHERE question_id = :qid ORDER BY display_order"
)
UPDATE_SQL = "UPDATE question_options SET text = :text, explanation = :explanation WHERE id = :id"


def apply_updates(execute, updates: list[dict], *, write: bool, undo: bool = False) -> dict[str, list[str]]:
    """Compare every question with the database and update the ones that match.

    `execute(sql, params)` runs one statement and returns its rows (an empty list for UPDATE).
    """
    before, after = ("new", "old") if undo else ("old", "new")
    result: dict[str, list[str]] = {"updated": [], "already_done": [], "changed_by_hand": [], "missing": []}
    for item in updates:
        qid = item["id"]
        rows = execute(SELECT_SQL, {"qid": qid})
        if not rows:
            result["missing"].append(qid)
            continue
        live = [(r[1], r[2] or "") for r in rows]
        current = [(o[before], o[f"{before}_explanation"]) for o in item["options"]]
        wanted = [(o[after], o[f"{after}_explanation"]) for o in item["options"]]
        correct = [i for i, r in enumerate(rows) if r[3]]
        if correct != [item["correct_index"]]:
            result["changed_by_hand"].append(qid)
        elif live == wanted:
            result["already_done"].append(qid)
        elif live != current:
            result["changed_by_hand"].append(qid)
        else:
            if write:
                for row, have, (text, explanation) in zip(rows, live, wanted):
                    if have != (text, explanation):
                        execute(UPDATE_SQL, {"id": row[0], "text": text, "explanation": explanation})
            result["updated"].append(qid)
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description="Update choice text of existing questions.")
    parser.add_argument("file", type=Path)
    parser.add_argument("--apply", action="store_true", help="write the changes (default: only show them)")
    parser.add_argument("--undo", action="store_true", help="put the old text back")
    args = parser.parse_args()

    if not os.getenv("DATABASE_URL"):
        print("ERROR: set DATABASE_URL first.", file=sys.stderr)
        return 1

    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    from sqlalchemy import text

    from app.config import DATABASE_URL
    from app.database import engine

    updates = json.loads(args.file.read_text(encoding="utf-8"))
    print(f"Target database: ...@{DATABASE_URL.split('@')[-1]}")

    with engine.begin() as conn:

        def execute(sql: str, params: dict) -> list:
            res = conn.execute(text(sql), params)
            return list(res.fetchall()) if res.returns_rows else []

        result = apply_updates(execute, updates, write=args.apply, undo=args.undo)

    print(f"{'Updated' if args.apply else 'Would update'}: {len(result['updated'])}")
    print(f"Already done: {len(result['already_done'])}")
    print(f"Skipped, edited by hand: {result['changed_by_hand'] or 'none'}")
    print(f"Skipped, not in the database: {result['missing'] or 'none'}")
    if not args.apply:
        print("Nothing was written. Add --apply to write the changes.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
