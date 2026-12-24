"""Chooses which questions go on a mock paper, and in what order.

The real JLPT is not a random handful of questions: each section has fixed question types in
a fixed order, a passage comes with all of its questions, and the two questions of the last
listening item share one recording. This module builds papers with that shape and prefers
questions the student has not met yet. It only sees plain values, never the database.
"""
from __future__ import annotations

import random
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field

from app.services.blueprints import SectionBlueprint

_KANJI = "一-龥々"
_KANJI_RE = re.compile(f"[{_KANJI}]")
_BLANK_RE = re.compile(r"（[ 　]*）")
_WORD_RE = re.compile(r"【(.+?)】")
_LISTENING_RE = re.compile(r"【N\d 聴解 問題\d ([^\s｜】]+)( 質問\d)?")
_READING_RE = re.compile(r"【文章([SMILF])\d")
_PAIR_NUMBER_RE = re.compile(r" 質問\d")

_READING_KINDS = {
    "S": "short",
    "M": "medium",
    "I": "integrated",
    "L": "long",
    "F": "information",
}

# A question heard as a pair is never split: 質問2 alone would replay a talk for one answer.
_NEVER_SPLIT = frozenset({"統合理解:pair"})


@dataclass(frozen=True)
class Candidate:
    id: str
    section: str
    prompt: str
    choices: tuple[str, ...]


@dataclass(frozen=True)
class Seen:
    """What the student has already met: papers each question was on, and practised ids."""

    mock_counts: Mapping[str, int] = field(default_factory=dict)
    practised: frozenset[str] = frozenset()

    def key(self, question_id: str) -> tuple[int, int]:
        return self.mock_counts.get(question_id, 0), int(question_id in self.practised)


def distribute_limit(
    limit: int,
    targets: list[tuple[str, int]],
    available: Mapping[str, int],
) -> dict[str, int]:
    """Spread ``limit`` questions across sections (or question types) in proportion to each
    target, capped by how many questions are actually available.

    Uses largest-remainder rounding, then fills any leftover slots where there is still
    capacity. This keeps a shortened mock (e.g. a 20-question sprint) representative
    instead of taking the first N from the earliest sections only.
    """
    total_target = sum(t for _, t in targets)
    if total_target <= 0:
        return {}

    ideal = {key: limit * target / total_target for key, target in targets}
    alloc = {key: min(int(ideal[key]), available.get(key, 0)) for key, _ in targets}

    total_available = sum(available.get(key, 0) for key, _ in targets)
    remaining = min(limit, total_available) - sum(alloc.values())

    # Prefer the largest fractional remainder, breaking ties by target.
    order = sorted(
        targets,
        key=lambda kt: (ideal[kt[0]] - int(ideal[kt[0]]), kt[1]),
        reverse=True,
    )
    while remaining > 0:
        progressed = False
        for key, _ in order:
            if remaining <= 0:
                break
            if alloc[key] < available.get(key, 0):
                alloc[key] += 1
                remaining -= 1
                progressed = True
        if not progressed:
            break
    return alloc


def question_kind(section: str, prompt: str, choices: Iterable[str]) -> str:
    """The JLPT question type, read from how the question is written. "other" when unknown."""
    title = prompt.split("\n", 1)[0]
    options = [c.strip() for c in choices]

    if section == "listening":
        match = _LISTENING_RE.match(title)
        if not match:
            return "other"
        return f"{match.group(1)}:pair" if match.group(2) else match.group(1)

    if section == "reading":
        match = _READING_RE.match(title)
        return _READING_KINDS[match.group(1)] if match else "other"

    if section == "grammar":
        if "★" in prompt:
            return "sentence_order"
        return "sentence_form" if _BLANK_RE.search(prompt) else "other"

    if section == "vocabulary":
        return _vocabulary_kind(prompt, options)

    return "other"


def _vocabulary_kind(prompt: str, options: list[str]) -> str:
    if prompt.startswith("【用法】"):
        return "usage"

    if _BLANK_RE.search(prompt):
        # 語形成 adds a short affix to a word: 未完成, 参加費. Its blank touches a kanji.
        beside_kanji = re.search(f"[{_KANJI}]（[ 　]*）|（[ 　]*）[{_KANJI}]", prompt)
        affixes = all(
            len(o) <= 2 and len(_KANJI_RE.findall(o)) < 2 for o in options
        )
        return "word_formation" if beside_kanji and affixes else "context"

    word = _WORD_RE.search(prompt)
    if not word:
        return "other"
    target = word.group(1)
    if _KANJI_RE.search(target):
        if any(_KANJI_RE.search(o) for o in options):
            return "paraphrase"
        # Readings keep the word's kana ending (控える -> ひかえる); synonyms mostly do not.
        ending = re.split(f"[{_KANJI}]", target)[-1]
        matching = sum(o.endswith(ending) for o in options)
        is_reading = matching * 2 >= len(options) or (matching and len(ending) > 1)
        return "kanji_reading" if is_reading else "paraphrase"
    # Spellings of a kana word are never longer than the word itself.
    spellings = all(
        _KANJI_RE.search(o) and len(o) <= max(3, len(target)) for o in options
    )
    return "orthography" if spellings else "paraphrase"


def _group_key(q: Candidate) -> str:
    """Questions on the same passage or recording share a key; all others stand alone."""
    if q.section not in ("reading", "listening") or "\n\n" not in q.prompt:
        return q.id
    return _PAIR_NUMBER_RE.sub("", q.prompt.rsplit("\n\n", 1)[0])


def _pick(
    units: list[list[Candidate]], count: int, seen: Seen, *, may_split: bool
) -> list[list[Candidate]]:
    """Take ``count`` questions from ``units``, least-seen first, whole units where they fit."""

    def staleness(unit: list[Candidate]) -> tuple[float, float]:
        keys = [seen.key(q.id) for q in unit]
        return sum(k[0] for k in keys) / len(keys), sum(k[1] for k in keys) / len(keys)

    picked: list[list[Candidate]] = []
    too_big: list[list[Candidate]] = []
    left = count
    for unit in sorted(units, key=staleness):
        if left <= 0:
            break
        if len(unit) <= left:
            picked.append(unit)
            left -= len(unit)
        else:
            too_big.append(unit)
    if left > 0 and too_big and may_split:
        # Part of a passage: its least-seen questions, still in their original order.
        unit = too_big[0]
        chosen = {q.id for q in sorted(unit, key=lambda q: seen.key(q.id))[:left]}
        picked.append([q for q in unit if q.id in chosen])
    return picked


def pick_section(
    pool: Iterable[Candidate],
    blueprint: SectionBlueprint | None,
    count: int,
    seen: Seen,
    rand: random.Random,
) -> list[str]:
    """Ids for one section of the paper, in the order the student should meet them."""
    kind_targets = list(blueprint.kinds) if blueprint else []
    kind_order = [kind for kind, _ in kind_targets]

    grouped: dict[str, list[Candidate]] = {}
    for q in sorted(pool, key=lambda q: q.id):
        grouped.setdefault(_group_key(q), []).append(q)

    by_kind: dict[str, list[list[Candidate]]] = {}
    for unit in grouped.values():
        kind = question_kind(unit[0].section, unit[0].prompt, unit[0].choices)
        by_kind.setdefault(kind, []).append(unit)
    for units in by_kind.values():
        rand.shuffle(units)  # ties in _pick are broken by this order

    chosen: dict[str, list[list[Candidate]]] = {}
    available = {kind: sum(map(len, units)) for kind, units in by_kind.items()}
    quotas = distribute_limit(count, kind_targets, available)
    for kind, quota in quotas.items():
        chosen[kind] = _pick(
            by_kind.get(kind, []), quota, seen, may_split=kind not in _NEVER_SPLIT
        )

    # Types the bank does not have yet leave gaps; fill them from the rest of the section.
    taken = {q.id for units in chosen.values() for unit in units for q in unit}
    missing = count - len(taken)
    for split_pass in (False, True):
        if missing <= 0:
            break
        rest = [
            unit
            for kind, units in by_kind.items()
            if not (split_pass and kind in _NEVER_SPLIT)
            for unit in units
            if not any(q.id in taken for q in unit)
        ]
        rand.shuffle(rest)
        for unit in _pick(rest, missing, seen, may_split=split_pass):
            kind = question_kind(unit[0].section, unit[0].prompt, unit[0].choices)
            chosen.setdefault(kind, []).append(unit)
            taken.update(q.id for q in unit)
            missing -= len(unit)

    # Last resort: single questions left over from passages that were only partly used.
    if missing > 0:
        leftovers = [
            q
            for kind, units in by_kind.items()
            if kind not in _NEVER_SPLIT
            for unit in units
            for q in unit
            if q.id not in taken
        ]
        for q in sorted(leftovers, key=lambda q: seen.key(q.id))[:missing]:
            key = _group_key(q)
            for units in chosen.values():
                for i, unit in enumerate(units):
                    if _group_key(unit[0]) == key:
                        units[i] = sorted([*unit, q], key=lambda x: x.id)

    ranks = {kind: i for i, kind in enumerate(kind_order)}
    ids: list[str] = []
    for kind in sorted(chosen, key=lambda k: ranks.get(k, len(ranks))):
        units = chosen[kind]
        rand.shuffle(units)
        ids.extend(q.id for unit in units for q in unit)
    return ids
