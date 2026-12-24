from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class SectionBlueprint:
    section: str
    label: str
    target_count: int
    duration_sec: int
    max_scaled_score: int | None = None
    min_scaled_score: int | None = None
    # Question types in exam order with how many of each (see mock_paper.question_kind).
    # Empty: the section has no fixed structure.
    kinds: tuple[tuple[str, int], ...] = ()


@dataclass(frozen=True)
class ScoreGroup:
    """A part of the exam that gets its own scaled score and its own minimum."""

    key: str
    label: str
    sections: tuple[str, ...]
    max_scaled_score: int
    min_scaled_score: int


@dataclass(frozen=True)
class ExamBlueprint:
    code: str
    name: str
    scoring_model: str  # "jft_250" | "jlpt_180"
    pass_total: int
    max_score: int
    duration_sec: int
    pass_rule_summary: str
    sections: tuple[SectionBlueprint, ...]
    score_groups: tuple[ScoreGroup, ...] = ()


# N1-N3 are scored in three parts of 60. N4 and N5 score everything but listening together.
_THREE_PART_SCORE = (
    ScoreGroup("language", "Language Knowledge", ("vocabulary", "grammar"), 60, 19),
    ScoreGroup("reading", "Reading", ("reading",), 60, 19),
    ScoreGroup("listening", "Listening", ("listening",), 60, 19),
)
_TWO_PART_SCORE = (
    ScoreGroup(
        "language_reading",
        "Language Knowledge & Reading",
        ("vocabulary", "grammar", "reading"),
        120,
        38,
    ),
    ScoreGroup("listening", "Listening", ("listening",), 60, 19),
)

# Question counts. jlpt.jp was down when these were set (Dec 2026), so check them against it.
# N2, N3 and N1's language counts are the 2010 tables as republished by study sites; the exam
# has since dropped a few questions. N4 is the shorter paper that fits its 115 minutes.
# N3 and N1 reading stay below the real count because the bank has only 15 questions each.
# No level has 文章の文法 questions yet, so other grammar questions fill those places.
EXAM_BLUEPRINTS: dict[str, ExamBlueprint] = {
    "JFT": ExamBlueprint(
        code="JFT",
        name="JFT-Basic",
        scoring_model="jft_250",
        pass_total=200,
        max_score=250,
        duration_sec=60 * 60,
        pass_rule_summary="200 / 250 overall pass threshold across all 4 sections (no individual section cutoff)",
        sections=(
            SectionBlueprint("vocabulary", "Script & Vocabulary", 15, 15 * 60),
            SectionBlueprint("grammar", "Conversation & Grammar", 15, 15 * 60),
            SectionBlueprint("reading", "Reading Comprehension", 10, 15 * 60),
            SectionBlueprint("listening", "Listening Comprehension", 10, 15 * 60),
        ),
    ),
    "N5": ExamBlueprint(
        code="N5",
        name="JLPT N5",
        scoring_model="jlpt_180",
        pass_total=80,
        max_score=180,
        duration_sec=90 * 60,
        pass_rule_summary="80 / 180 overall pass AND sectional minimums (Language Knowledge+Reading >= 38/120, Listening >= 19/60)",
        sections=(
            SectionBlueprint(
                "vocabulary",
                "Vocabulary & Kanji",
                15,
                20 * 60,
                max_scaled_score=40,
            ),
            SectionBlueprint(
                "grammar",
                "Grammar",
                15,
                20 * 60,
                max_scaled_score=40,
            ),
            SectionBlueprint(
                "reading",
                "Reading",
                10,
                20 * 60,
                max_scaled_score=40,
            ),
            SectionBlueprint(
                "listening",
                "Listening",
                10,
                30 * 60,
                max_scaled_score=60,
                min_scaled_score=19,
            ),
        ),
        score_groups=_TWO_PART_SCORE,
    ),
    "N4": ExamBlueprint(
        code="N4",
        name="JLPT N4",
        scoring_model="jlpt_180",
        pass_total=90,
        max_score=180,
        duration_sec=115 * 60,
        pass_rule_summary="90 / 180 overall pass AND sectional minimums (Knowledge+Reading >= 38/120, Listening >= 19/60)",
        sections=(
            SectionBlueprint(
                "vocabulary",
                "Vocabulary & Kanji",
                28,
                25 * 60,
                max_scaled_score=40,
                kinds=(
                    ("kanji_reading", 7),
                    ("orthography", 5),
                    ("context", 8),
                    ("paraphrase", 4),
                    ("usage", 4),
                ),
            ),
            SectionBlueprint(
                "grammar",
                "Grammar",
                21,
                25 * 60,
                max_scaled_score=40,
                kinds=(
                    ("sentence_form", 13),
                    ("sentence_order", 4),
                ),
            ),
            SectionBlueprint(
                "reading",
                "Reading",
                10,
                30 * 60,
                max_scaled_score=40,
            ),
            SectionBlueprint(
                "listening",
                "Listening",
                28,
                35 * 60,
                max_scaled_score=60,
                min_scaled_score=19,
                kinds=(
                    ("課題理解", 8),
                    ("ポイント理解", 7),
                    ("発話表現", 5),
                    ("即時応答", 8),
                ),
            ),
        ),
        score_groups=_TWO_PART_SCORE,
    ),
    "N3": ExamBlueprint(
        code="N3",
        name="JLPT N3",
        scoring_model="jlpt_180",
        pass_total=95,
        max_score=180,
        duration_sec=140 * 60,
        pass_rule_summary="95 / 180 overall pass AND >= 19/60 minimum in each JLPT section",
        sections=(
            SectionBlueprint(
                "vocabulary",
                "Vocabulary & Kanji",
                35,
                30 * 60,
                max_scaled_score=30,
                kinds=(
                    ("kanji_reading", 8),
                    ("orthography", 6),
                    ("context", 11),
                    ("paraphrase", 5),
                    ("usage", 5),
                ),
            ),
            SectionBlueprint(
                "grammar",
                "Grammar",
                23,
                35 * 60,
                max_scaled_score=30,
                kinds=(
                    ("sentence_form", 13),
                    ("sentence_order", 5),
                ),
            ),
            SectionBlueprint(
                "reading",
                "Reading",
                10,
                35 * 60,
                max_scaled_score=60,
                min_scaled_score=19,
            ),
            SectionBlueprint(
                "listening",
                "Listening",
                28,
                40 * 60,
                max_scaled_score=60,
                min_scaled_score=19,
                kinds=(
                    ("課題理解", 6),
                    ("ポイント理解", 6),
                    ("概要理解", 3),
                    ("発話表現", 4),
                    ("即時応答", 9),
                ),
            ),
        ),
        score_groups=_THREE_PART_SCORE,
    ),
    "N2": ExamBlueprint(
        code="N2",
        name="JLPT N2",
        scoring_model="jlpt_180",
        pass_total=90,
        max_score=180,
        duration_sec=155 * 60,
        pass_rule_summary="90 / 180 overall pass AND >= 19/60 minimum in Language Knowledge, Reading, and Listening",
        sections=(
            SectionBlueprint(
                "vocabulary",
                "Vocabulary & Kanji",
                32,
                25 * 60,
                max_scaled_score=30,
                kinds=(
                    ("kanji_reading", 5),
                    ("orthography", 5),
                    ("word_formation", 5),
                    ("context", 7),
                    ("paraphrase", 5),
                    ("usage", 5),
                ),
            ),
            SectionBlueprint(
                "grammar",
                "Grammar",
                22,
                20 * 60,
                max_scaled_score=30,
                kinds=(
                    ("sentence_form", 12),
                    ("sentence_order", 5),
                ),
            ),
            SectionBlueprint(
                "reading",
                "Reading",
                21,
                60 * 60,
                max_scaled_score=60,
                min_scaled_score=19,
                kinds=(
                    ("short", 5),
                    ("medium", 9),
                    ("integrated", 2),
                    ("long", 3),
                    ("information", 2),
                ),
            ),
            SectionBlueprint(
                "listening",
                "Listening",
                32,
                50 * 60,
                max_scaled_score=60,
                min_scaled_score=19,
                kinds=(
                    ("課題理解", 5),
                    ("ポイント理解", 6),
                    ("概要理解", 5),
                    ("即時応答", 12),
                    ("統合理解", 2),
                    ("統合理解:pair", 2),
                ),
            ),
        ),
        score_groups=_THREE_PART_SCORE,
    ),
    "N1": ExamBlueprint(
        code="N1",
        name="JLPT N1",
        scoring_model="jlpt_180",
        pass_total=100,
        max_score=180,
        duration_sec=165 * 60,
        pass_rule_summary="100 / 180 overall pass AND >= 19/60 minimum in Language Knowledge, Reading, and Listening",
        sections=(
            SectionBlueprint(
                "vocabulary",
                "Vocabulary & Kanji",
                25,
                25 * 60,
                max_scaled_score=30,
                kinds=(
                    ("kanji_reading", 6),
                    ("context", 7),
                    ("paraphrase", 6),
                    ("usage", 6),
                ),
            ),
            SectionBlueprint(
                "grammar",
                "Grammar",
                20,
                25 * 60,
                max_scaled_score=30,
                kinds=(
                    ("sentence_form", 10),
                    ("sentence_order", 5),
                ),
            ),
            SectionBlueprint(
                "reading",
                "Reading",
                15,
                60 * 60,
                max_scaled_score=60,
                min_scaled_score=19,
            ),
            SectionBlueprint(
                "listening",
                "Listening",
                10,
                55 * 60,
                max_scaled_score=60,
                min_scaled_score=19,
            ),
        ),
        score_groups=_THREE_PART_SCORE,
    ),
}

SECTION_DISPLAY_NAMES: dict[str, str] = {
    "vocabulary": "Vocabulary & Kanji",
    "grammar": "Grammar",
    "reading": "Reading",
    "listening": "Listening",
}


def get_blueprint(exam_code: str) -> ExamBlueprint:
    code = exam_code.strip().upper()
    if code not in EXAM_BLUEPRINTS:
        raise KeyError(f"Unsupported exam code: {exam_code}")
    return EXAM_BLUEPRINTS[code]


def infer_topic_tag(section: str, prompt: str) -> str:
    """Assign lightweight topic metadata from Japanese prompt features for weak-topic diagnosis."""
    text = prompt or ""
    if section == "grammar":
        for marker, tag in [
            ("から", "cause-reason"),
            ("ので", "cause-reason"),
            ("のに", "contrast"),
            ("けれど", "contrast"),
            ("ば", "conditionals"),
            ("たら", "conditionals"),
            ("なら", "conditionals"),
            ("て", "verb-conjugation"),
            ("ない", "negation"),
            ("よう", "volitional-appearance"),
            ("れる", "passive-potential"),
            ("させ", "causative"),
            (" honor", "keigo"),
            ("お", "polite-expressions"),
        ]:
            if marker in text:
                return tag
        return "grammar-usage"
    if section == "vocabulary":
        if "読み" in text or "かんじ" in text or "漢字" in text:
            return "kanji-reading"
        return "word-meaning"
    if section == "reading":
        return "passage-comprehension"
    if section == "listening":
        return "listening-comprehension"
    return "general"
