import type { PracticeGrade, Question } from "@/types/question";

export interface ShuffledChoice {
  /** Backend option id used to grade this choice: `${question.id}::opt-${originalIndex}`. */
  optionId: string;
  displayText: string;
  originalText: string;
  originalIndex: number;
}

export interface SessionQuestion {
  question: Question;
  choices: ShuffledChoice[];
}

/** Remove a leading option prefix like "1. ", "2) ", or "A. " when content follows. */
export function stripChoiceLabel(choice: string): string {
  const trimmed = choice.trim();
  const stripped = trimmed.replace(/^(?:\d+|[A-Za-z])[.)]\s+/, "");
  return stripped || trimmed;
}

/** Deterministic backend option id for a choice (matches the seeder's id scheme). */
export function optionIdFor(questionId: string, originalIndex: number): string {
  return `${questionId}::opt-${originalIndex}`;
}

/** Filter questions by exam and section ("ALL" disables either filter). */
export function filterQuestions(
  questions: Question[],
  exam: string,
  section: string
): Question[] {
  return questions.filter((q) => {
    const examMatch = exam === "ALL" || q.exam.toUpperCase() === exam.toUpperCase();
    const sectionMatch =
      section === "ALL" || q.section.toLowerCase() === section.toLowerCase();
    return examMatch && sectionMatch;
  });
}

/**
 * Shuffle a question's choices (Fisher-Yates) so positions vary every session.
 * Listening choices keep their original order: the audio reads them out by number.
 * Correctness is intentionally NOT computed here — it is resolved per answer by the
 * backend grade endpoint, keyed by `optionId`.
 */
export function shuffleQuestionChoices(
  question: Question,
  randomFn: () => number = Math.random
): SessionQuestion {
  const items: ShuffledChoice[] = question.choices.map((choice, idx) => ({
    optionId: optionIdFor(question.id, idx),
    displayText: stripChoiceLabel(choice),
    originalText: choice,
    originalIndex: idx,
  }));

  if (question.section.toLowerCase() !== "listening") {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(randomFn() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
  }

  return { question, choices: items };
}

/** Prepare a quiz session with freshly shuffled choices (listening keeps its order). */
export function prepareSessionQuestions(
  questions: Question[],
  randomFn: () => number = Math.random
): SessionQuestion[] {
  return questions.map((q) => shuffleQuestionChoices(q, randomFn));
}

// A spoken line in a listening transcript: （ナレーター）… or a short speaker label then 「.
const SPOKEN_LINE_RE = /^(（ナレーター）|[^\s「」【】［］]{1,8}「)/;

/**
 * Split a listening prompt into what the student may read while listening (`visible`:
 * the title, any ［場面］ scene line, and the final question) and the spoken dialogue
 * (`transcript`). Used only when audio exists: showing the dialogue as text would turn
 * a listening question into a reading one.
 */
export function splitListeningPrompt(prompt: string): {
  visible: string;
  transcript: string;
} {
  const lines = prompt.split("\n");
  const spoken = lines.filter((l) => SPOKEN_LINE_RE.test(l.trim()));
  const visible = lines
    .filter((l) => !SPOKEN_LINE_RE.test(l.trim()))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { visible, transcript: spoken.join("\n") };
}

/**
 * The part of an unanswered N1/N2/N3 listening prompt that would give the answer away in the
 * real exam. The topic after ｜ is never printed there, and in 概要理解 and 統合理解 the
 * question is only heard after the talk, so before answering just the task label remains. Other levels, and
 * other tasks' questions, are returned unchanged.
 */
export function hideListeningSpoilers(visible: string): string {
  const [title, ...rest] = visible.split("\n");
  if (!/N[123] 聴解/.test(title)) return visible;
  const label = title.replace(/｜[^】]*/, "");
  return /概要理解|統合理解/.test(title) ? label : [label, ...rest].join("\n");
}

// JLPT listening tasks whose choices are only read aloud, never printed in the booklet.
// Matched by task name because the 問題 number differs by level: N4 has 発話表現 as 問題3 and
// 即時応答 as 問題4, while N2 has 概要理解 as 問題3. 統合理解 prints its choices only for the last
// item, whose two questions are labelled 質問1 and 質問2.
const SPOKEN_CHOICES_RE = /聴解.*(発話表現|概要理解|即時応答|統合理解(?! 質問))/;

/**
 * True when a question's choices are heard in its audio and must stay hidden (numbers
 * only) until the student answers. Without audio the text is the only way to know the
 * choices, so they are always shown.
 */
export function hasSpokenOnlyChoices(prompt: string, audioUrl?: string | null): boolean {
  return Boolean(audioUrl) && SPOKEN_CHOICES_RE.test(prompt.split("\n")[0]);
}

export interface ChoiceFeedback {
  tone: "correct" | "picked-wrong" | "other";
  /** Short label for the box, so the result never depends on color alone. */
  tag: string | null;
  /** Why this choice is right or wrong. */
  reason: string;
  /** The question's general rule, given only to the correct choice. */
  rule: string;
}

/**
 * What to show inside one answer box once the backend has graded the question. Returns
 * null until then, so nothing about the answer can appear before the student commits.
 */
export function choiceFeedback(
  grade: PracticeGrade | undefined,
  optionId: string,
  pickedId: string | undefined
): ChoiceFeedback | null {
  if (!grade) return null;
  const graded = grade.options.find((o) => o.id === optionId);
  const isPicked = pickedId === optionId;
  const reason = graded?.explanation?.trim() ?? "";
  if (graded?.is_correct) {
    // Most stored reasons start with "Correct:", which the tag already says.
    const why = reason
      .replace(/^Correct(?:[.:]\s*|$)/, "")
      .replace(/^[a-z]/, (c) => c.toUpperCase());
    const rule = grade.explanation?.trim() ?? "";
    return {
      tone: "correct",
      tag: isPicked ? "Your pick · Correct" : "Correct answer",
      reason: why,
      rule: rule === why ? "" : rule,
    };
  }
  return {
    tone: isPicked ? "picked-wrong" : "other",
    tag: isPicked ? "Your pick · Wrong" : null,
    reason,
    rule: "",
  };
}
