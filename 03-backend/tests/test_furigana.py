from __future__ import annotations

import csv
import re
from pathlib import Path

import pytest

from app.services.furigana import _entries, furigana_for, plain_text
from app.services.furigana import tested_words as words_tested_by
from tests.test_mock_engine import _register_and_headers, client  # noqa: F401

CSV_PATH = Path(__file__).resolve().parents[2] / "01-mistake-bank" / "mistakes.csv"
with CSV_PATH.open(encoding="utf-8-sig", newline="") as f:
    ROWS = {r["id"]: r for r in csv.DictReader(f)}

RUN = re.compile(r"\{([^|{}]+)\|([^{}]+)\}")


def _choices(row: dict[str, str]) -> list[str]:
    return [re.sub(r"^\d+\.\s*", "", c).strip() for c in row["choices"].split(" | ")]


def test_every_entry_is_the_question_plus_hiragana_readings():
    assert {k.split("-")[0] for k in _entries()} == {"N4", "N3", "N2", "JFT"}
    for qid, entry in _entries().items():
        assert plain_text(entry["prompt"]) == ROWS[qid]["question"].strip(), qid
        assert [plain_text(c) for c in entry["choices"]] == _choices(ROWS[qid]), qid
        for kanji, reading in RUN.findall(entry["prompt"] + "".join(entry["choices"])):
            assert re.fullmatch("[一-龯々ヶ・]+", kanji), (qid, kanji)
            assert re.fullmatch("[ぁ-んー]+", reading), (qid, kanji, reading)


def test_the_word_a_question_tests_never_shows_its_reading():
    checked = 0
    for qid, row in ROWS.items():
        asks_reading = re.search(r"\((Kanji Reading|Orthography)\)$", row["source"]) or (
            row["exam"] == "JFT" and row["section"] == "vocabulary"
        )
        word = re.search("【(.+?)】", row["question"])
        if qid not in _entries() or not (asks_reading and word):
            continue
        checked += 1
        entry = _entries()[qid]
        assert f"【{word[1]}】" in entry["prompt"], qid
        assert entry["choices"] == _choices(row), qid
    assert checked > 100


@pytest.mark.parametrize(
    ("qid", "has", "plain"),
    [
        ("N2-R10", "雰囲気|ふんいき", "職場"),  # N1 kanji yes, N2 kanji no
        ("JFT-052", "事務所|じむしょ", "明日"),
        ("N3-L05", "運転免許証|うんてんめんきょしょう", "車"),
    ],
)
def test_only_hard_kanji_get_furigana(qid, has, plain):
    prompt = _entries()[qid]["prompt"]
    assert "{" + has + "}" in prompt
    assert plain in ROWS[qid]["question"]
    assert not any(plain in kanji for kanji, _ in RUN.findall(prompt))


def test_text_an_admin_edited_shows_plain():
    text = ROWS["N2-R10"]["question"].strip()
    assert furigana_for("N2-R10", text)
    assert furigana_for("N2-R10", text + "。") is None
    assert furigana_for("no-such-question", text) is None


def test_hide_drops_only_the_tested_words():
    text = ROWS["JFT-052"]["question"].strip()
    shown = furigana_for("JFT-052", text, hide=frozenset({"事務所"}))
    assert "事務所|" not in shown and "先輩|せんぱい" in shown
    assert plain_text(shown) == text


@pytest.mark.parametrize("exam", ["JFT", "N4", "N3", "N2"])
def test_mock_shows_furigana_without_answering_another_question(client, exam):  # noqa: F811
    headers = _register_and_headers(client, f"furigana-{exam}@example.com", "F")
    resp = client.post(
        "/api/v1/attempts", json={"exam_code": exam, "mode": "full"}, headers=headers
    )
    assert resp.status_code in (200, 201), resp.text
    attempt = resp.json()
    questions = attempt["questions"]
    tested = words_tested_by(q["question_id"] for q in questions)
    marked = 0
    for q in questions:
        pairs = [(q["prompt"], q["prompt_furigana"])]
        pairs += [(o["text"], o["furigana"]) for o in q["options"]]
        for text, furigana in pairs:
            if furigana is None:
                continue
            marked += 1
            assert plain_text(furigana) == text
            assert not any(w in kanji for kanji, _ in RUN.findall(furigana) for w in tested)
    assert marked > 5


def test_practice_choices_line_up_with_their_furigana(client):  # noqa: F811
    resp = client.post(
        "/api/v1/practice/session", json={"exam_code": "N3", "section": "reading", "limit": 20}
    )
    questions = resp.json()["questions"]
    assert any(q["question_furigana"] for q in questions)
    for q in questions:
        assert len(q["choices"]) == len(q["choices_furigana"])
        for text, furigana in zip(q["choices"], q["choices_furigana"]):
            assert furigana is None or plain_text(furigana) == text
