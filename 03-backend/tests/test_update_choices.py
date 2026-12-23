from __future__ import annotations

import json
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from update_choices import apply_updates

UPDATES = json.loads(
    (ROOT / "content_updates" / "2026-12-24-n2-reading-choices.json").read_text(encoding="utf-8")
)


def _db():
    conn = sqlite3.connect(":memory:")
    conn.execute(
        "CREATE TABLE question_options (id TEXT PRIMARY KEY, question_id TEXT, display_order INT, "
        "text TEXT, is_correct BOOLEAN, explanation TEXT)"
    )
    for item in UPDATES:
        for i, o in enumerate(item["options"]):
            conn.execute(
                "INSERT INTO question_options VALUES (?,?,?,?,?,?)",
                (f"{item['id']}::opt-{i}", item["id"], i, o["old"], i == item["correct_index"], o["old_explanation"]),
            )
    return conn, lambda sql, params: conn.execute(sql, params).fetchall()


def _dump(conn):
    return conn.execute("SELECT * FROM question_options ORDER BY id").fetchall()


def test_preview_apply_repeat_and_undo():
    conn, execute = _db()
    start = _dump(conn)
    n = len(UPDATES)

    assert len(apply_updates(execute, UPDATES, write=False)["updated"]) == n
    assert _dump(conn) == start

    assert len(apply_updates(execute, UPDATES, write=True)["updated"]) == n
    changed = _dump(conn)
    assert changed != start
    # Ids, order and the correct choice never move.
    assert [(r[0], r[2], r[4]) for r in changed] == [(r[0], r[2], r[4]) for r in start]

    assert len(apply_updates(execute, UPDATES, write=True)["already_done"]) == n
    assert len(apply_updates(execute, UPDATES, write=True, undo=True)["updated"]) == n
    assert _dump(conn) == start


def test_skips_edited_missing_and_rekeyed_questions():
    conn, execute = _db()
    a, b, c = (u["id"] for u in UPDATES[:3])
    conn.execute("UPDATE question_options SET text = 'edited' WHERE id = ?", (f"{a}::opt-0",))
    conn.execute("DELETE FROM question_options WHERE question_id = ?", (b,))
    conn.execute("UPDATE question_options SET is_correct = NOT is_correct WHERE question_id = ?", (c,))

    result = apply_updates(execute, UPDATES, write=True)
    assert result["changed_by_hand"] == [a, c]
    assert result["missing"] == [b]
    assert len(result["updated"]) == len(UPDATES) - 3
    assert conn.execute("SELECT text FROM question_options WHERE id = ?", (f"{a}::opt-0",)).fetchone() == ("edited",)
