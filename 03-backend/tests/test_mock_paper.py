"""The shape of a mock paper, checked against the real question bank. No database needed."""
from __future__ import annotations

import json
import random
import sys
from collections import Counter
from pathlib import Path

import pytest

BACKEND_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_ROOT))

from app.services.blueprints import EXAM_BLUEPRINTS
from app.services.mock_paper import Candidate, Seen, pick_section, question_kind
from app.services.seeder import strip_choice_label

BANK = json.loads(
    (BACKEND_ROOT.parent / "02-web-app" / "data" / "questions.json").read_text(encoding="utf-8")
)


def _pool(exam: str, section: str) -> list[Candidate]:
    return [
        Candidate(
            q["id"], section, q["question"], tuple(strip_choice_label(c) for c in q["choices"])
        )
        for q in BANK
        if q["exam"] == exam and q["section"] == section
    ]


def _blueprint(exam: str, section: str):
    return next(s for s in EXAM_BLUEPRINTS[exam].sections if s.section == section)


def _paper(exam: str, section: str, *, count: int | None = None, seed: int = 1, seen: Seen | None = None):
    bp = _blueprint(exam, section)
    pool = _pool(exam, section)
    ids = pick_section(pool, bp, count or bp.target_count, seen or Seen(), random.Random(seed))
    by_id = {q.id: q for q in pool}
    return [by_id[i] for i in ids]


def _kinds(paper: list[Candidate]) -> list[str]:
    return [question_kind(q.section, q.prompt, q.choices) for q in paper]


@pytest.mark.parametrize(
    "prompt,choices,kind",
    [
        ("この計画には多くの【課題】が残されている。", ["かだい", "かせい"], "kanji_reading"),
        ("発言を【控える】ことにした。", ["ささえる", "ひかえる"], "kanji_reading"),
        ("関係は【次第に】悪化した。", ["いっきに", "ますます", "たちまち", "だんだん"], "paraphrase"),
        ("責任者に【にんめい】された。", ["任命", "人命"], "orthography"),
        ("【きわめて】重要だ。", ["ほぼ", "たまに", "非常に", "少し"], "paraphrase"),
        ("この書類は（ ）完成のままだ。", ["未", "無"], "word_formation"),
        ("他人の意見に（ ）を傾ける。", ["足", "耳"], "context"),
        ("【用法】手際", ["料理人の手際が良い。", "天気の手際が悪い。"], "usage"),
    ],
)
def test_vocabulary_question_types_are_recognised(prompt, choices, kind):
    assert question_kind("vocabulary", prompt, choices) == kind


def test_every_n2_question_type_has_enough_questions_for_a_paper():
    for section in EXAM_BLUEPRINTS["N2"].sections:
        have = Counter(_kinds(_pool("N2", section.section)))
        for kind, needed in section.kinds:
            assert have[kind] >= needed, (section.section, kind)


def test_n2_listening_follows_the_exam_mix_and_order():
    kinds = _kinds(_paper("N2", "listening"))
    assert kinds == (
        ["課題理解"] * 5
        + ["ポイント理解"] * 6
        + ["概要理解"] * 5
        + ["即時応答"] * 12
        + ["統合理解"] * 2
        + ["統合理解:pair"] * 2
    )


@pytest.mark.parametrize("count", [1, 6, 20, 32, 106])
def test_questions_on_one_recording_stay_together(count):
    for seed in range(20):
        titles = [q.prompt.split("\n")[0] for q in _paper("N2", "listening", count=count, seed=seed)]
        assert len(titles) == count
        for i, title in enumerate(titles):
            if "質問1" in title:
                assert titles[i + 1] == title.replace("質問1", "質問2")
            if "質問2" in title:
                assert titles[i - 1] == title.replace("質問2", "質問1")


def test_n2_reading_keeps_passages_whole_and_in_order():
    paper = _paper("N2", "reading")
    assert Counter(_kinds(paper)) == {
        "short": 5, "medium": 9, "integrated": 2, "long": 3, "information": 2,
    }
    passages = [q.prompt.split("\n")[0] for q in paper]
    # One block per passage: 5 short, 3 medium, 1 integrated, 1 long, 1 information.
    assert sum(a != b for a, b in zip([None, *passages], passages)) == 11
    for a, b in zip(paper, paper[1:]):
        if a.prompt.split("\n")[0] == b.prompt.split("\n")[0]:
            assert a.id < b.id


@pytest.mark.parametrize("section", ["vocabulary", "grammar", "reading", "listening"])
def test_second_n2_mock_repeats_nothing(section):
    first = {q.id for q in _paper("N2", section)}
    second = {q.id for q in _paper("N2", section, seen=Seen(Counter(first)), seed=2)}
    assert not first & second


def test_practised_questions_come_after_unseen_ones():
    pool = _pool("JFT", "grammar")
    practised = frozenset(q.id for q in pool[:20])
    paper = _paper("JFT", "grammar", seen=Seen(practised=practised))
    assert not {q.id for q in paper} & practised


@pytest.mark.parametrize("exam", ["JFT", "N4", "N3", "N2", "N1"])
def test_any_length_fills_without_duplicates(exam):
    for bp in EXAM_BLUEPRINTS[exam].sections:
        size = len(_pool(exam, bp.section))
        if not size:
            continue
        for count in (1, 3, 20, bp.target_count, 200):
            ids = [q.id for q in _paper(exam, bp.section, count=count)]
            assert len(ids) == len(set(ids)) == min(count, size), (bp.section, count)


def test_section_times_add_up_to_the_exam_time():
    for bp in EXAM_BLUEPRINTS.values():
        assert sum(s.duration_sec for s in bp.sections) == bp.duration_sec, bp.code
        if bp.score_groups:
            assert sum(g.max_scaled_score for g in bp.score_groups) == bp.max_score
        for section in bp.sections:
            assert sum(n for _, n in section.kinds) <= section.target_count
