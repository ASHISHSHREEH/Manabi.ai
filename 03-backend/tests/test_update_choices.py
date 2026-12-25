from __future__ import annotations

import copy
import json
import re
import sqlite3
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from update_choices import apply_updates, check_updates

UPDATE_FILES = {
    path.stem: json.loads(path.read_text(encoding="utf-8"))
    for path in sorted((ROOT / "content_updates").glob("*.json"))
}
N2_READING = UPDATE_FILES["2026-12-24-n2-reading-choices"]
QUESTION_BANK = ROOT.parent / "02-web-app" / "data" / "questions.json"


def _option(old, new=None, note="note", new_note=None):
    return {"old": old, "new": new or old, "old_explanation": note, "new_explanation": new_note or note}


# One entry per kind of change: sentence, main explanation, both, choices only.
MIXED = [
    {"id": "Q1", "correct_index": 0, "options": [_option("a"), _option("b", "b2")],
     "old_prompt": "old sentence", "new_prompt": "new sentence"},
    {"id": "Q2", "correct_index": 1, "options": [_option("a"), _option("b", "b2", "n", "n2")],
     "old_question_explanation": "old order", "new_question_explanation": "new order"},
    {"id": "Q3", "correct_index": 0, "options": [_option("a"), _option("b")],
     "old_prompt": "p", "new_prompt": "p2",
     "old_question_explanation": "e", "new_question_explanation": "e2"},
    {"id": "Q4", "correct_index": 0, "options": [_option("a"), _option("b", "c")]},
]


def _db(updates):
    conn = sqlite3.connect(":memory:")
    conn.execute("CREATE TABLE questions (id TEXT PRIMARY KEY, prompt TEXT, explanation TEXT)")
    conn.execute(
        "CREATE TABLE question_options (id TEXT PRIMARY KEY, question_id TEXT, display_order INT, "
        "text TEXT, is_correct BOOLEAN, explanation TEXT)"
    )
    for item in updates:
        conn.execute(
            "INSERT INTO questions VALUES (?,?,?)",
            (item["id"], item.get("old_prompt", "prompt"), item.get("old_question_explanation", "why")),
        )
        for i, o in enumerate(item["options"]):
            conn.execute(
                "INSERT INTO question_options VALUES (?,?,?,?,?,?)",
                (f"{item['id']}::opt-{i}", item["id"], i, o["old"], i == item["correct_index"], o["old_explanation"]),
            )
    return conn, lambda sql, params: conn.execute(sql, params).fetchall()


def _dump(conn):
    return (
        conn.execute("SELECT * FROM questions ORDER BY id").fetchall(),
        conn.execute("SELECT * FROM question_options ORDER BY id").fetchall(),
    )


@pytest.mark.parametrize("updates", [*UPDATE_FILES.values(), MIXED], ids=[*UPDATE_FILES, "mixed"])
def test_preview_apply_repeat_and_undo(updates):
    check_updates(updates)
    conn, execute = _db(updates)
    start = _dump(conn)
    n = len(updates)

    preview = apply_updates(execute, updates, write=False)
    assert len(preview["updated"]) == n
    assert _dump(conn) == start

    applied = apply_updates(execute, updates, write=True)
    assert applied == preview  # the preview lists exactly what gets written
    changed = _dump(conn)
    assert changed != start
    # Ids, order and the correct choice never move.
    assert [(r[0], r[2], r[4]) for r in changed[1]] == [(r[0], r[2], r[4]) for r in start[1]]

    assert len(apply_updates(execute, updates, write=True)["already_done"]) == n
    assert len(apply_updates(execute, updates, write=True, undo=True)["updated"]) == n
    assert _dump(conn) == start


def test_update_files_match_the_question_bank():
    """After every update file is applied, live questions read the same as the bank."""
    bank = {q["id"]: q for q in json.loads(QUESTION_BANK.read_text(encoding="utf-8"))}
    latest = {item["id"]: item for updates in UPDATE_FILES.values() for item in updates}
    for qid, item in latest.items():
        q = bank[qid]
        assert [re.sub(r"^\d+\.\s*", "", c) for c in q["choices"]] == [o["new"] for o in item["options"]], qid
        assert q["choice_explanations"] == [o["new_explanation"] for o in item["options"]], qid
        assert q["answer"] == q["choices"][item["correct_index"]], qid
        assert q["question"] == item.get("new_prompt", q["question"]), qid
        assert q["explanation"] == item.get("new_question_explanation", q["explanation"]), qid


def test_lists_and_writes_sentence_and_main_explanation():
    conn, execute = _db(MIXED)
    changes = apply_updates(execute, MIXED, write=True)["changes"]
    assert ("Q1", "question", "old sentence", "new sentence") in changes
    assert ("Q2", "main explanation", "old order", "new order") in changes
    assert ("Q2", "choice 2 note", "n", "n2") in changes
    assert _dump(conn)[0] == [
        ("Q1", "new sentence", "why"),
        ("Q2", "prompt", "new order"),
        ("Q3", "p2", "e2"),
        ("Q4", "prompt", "why"),
    ]


def test_skips_edited_missing_and_rekeyed_questions():
    conn, execute = _db(N2_READING)
    a, b, c = (u["id"] for u in N2_READING[:3])
    conn.execute("UPDATE question_options SET text = 'edited' WHERE id = ?", (f"{a}::opt-0",))
    conn.execute("DELETE FROM question_options WHERE question_id = ?", (b,))
    conn.execute("UPDATE question_options SET is_correct = NOT is_correct WHERE question_id = ?", (c,))

    result = apply_updates(execute, N2_READING, write=True)
    assert result["changed_by_hand"] == [a, c]
    assert result["missing"] == [b]
    assert len(result["updated"]) == len(N2_READING) - 3
    assert conn.execute("SELECT text FROM question_options WHERE id = ?", (f"{a}::opt-0",)).fetchone() == ("edited",)


def test_edited_sentence_or_explanation_skips_the_whole_question():
    conn, execute = _db(MIXED)
    conn.execute("UPDATE questions SET prompt = 'edited' WHERE id = 'Q1'")
    conn.execute("UPDATE questions SET explanation = 'edited' WHERE id = 'Q2'")
    start = _dump(conn)
    result = apply_updates(execute, MIXED[:2], write=True)
    assert result["changed_by_hand"] == ["Q1", "Q2"]
    assert _dump(conn) == start


@pytest.mark.parametrize(
    "change",
    [
        lambda u: u.update(new_promt="typo"),
        lambda u: u.pop("new_prompt"),
        lambda u: u["options"][0].pop("new"),
        lambda u: u["options"][0].update(new=" "),
        lambda u: u.update(id="Q2"),
    ],
)
def test_refuses_a_malformed_file(change):
    updates = copy.deepcopy(MIXED)
    change(updates[0])
    with pytest.raises(ValueError):
        check_updates(updates)
