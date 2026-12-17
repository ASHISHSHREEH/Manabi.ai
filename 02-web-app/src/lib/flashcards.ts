import type { Question } from "../types/question.ts";
import { stripChoiceLabel } from "./quiz.ts";

export type FlashcardTaskKey =
  | "hub.flashcard.task.reading"
  | "hub.flashcard.task.meaning"
  | "hub.flashcard.task.blank"
  | "hub.flashcard.task.general";

// Ranges: ぀-ゟ hiragana, ゠-ヿ katakana (incl. the ー prolonged-sound mark); brackets are
// the full-width 【 】 highlight pair; blanks are full-width/ASCII parens, 　 full-width
// space, and ＿/_ underscores. (Matches the heuristic that previously lived in StudyHub.)
const HIGHLIGHT_RE = /【[^】]+】/;
const KANA_ONLY_RE = /^[぀-ゟ゠-ヿ\s]+$/;
const BLANK_RE = /[（(][\s　]*[）)]|＿＿|___/;

/**
 * Pick the instruction shown above a flashcard. Reading-comprehension items are keyed off
 * the structured `section` FIRST — the prompt heuristic below otherwise mistakes a reading
 * passage's highlight markup for a vocabulary word and shows "closest meaning". For vocab /
 * grammar the heuristic inspects the prompt and choices.
 */
export function getFlashcardTaskKey(q: Question): FlashcardTaskKey {
  if ((q.section ?? "").toLowerCase() === "reading") {
    return "hub.flashcard.task.reading";
  }

  const prompt = q.question ?? "";
  const src = (q.source ?? "").toLowerCase();
  if (src.includes("reading") || src.includes("kanji")) {
    return "hub.flashcard.task.reading";
  }
  if (HIGHLIGHT_RE.test(prompt)) {
    // Highlighted word in brackets; if every choice is kana-only it's a reading question,
    // otherwise a meaning/usage one.
    const kanaOnly = q.choices.every((c) => KANA_ONLY_RE.test(stripChoiceLabel(c)));
    return kanaOnly ? "hub.flashcard.task.reading" : "hub.flashcard.task.meaning";
  }
  if (BLANK_RE.test(prompt)) {
    return "hub.flashcard.task.blank";
  }
  return "hub.flashcard.task.general";
}
