import type { Question } from "@/types/question";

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

  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(randomFn() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }

  return { question, choices: items };
}

/** Prepare a quiz session with freshly shuffled choices for every question. */
export function prepareSessionQuestions(
  questions: Question[],
  randomFn: () => number = Math.random
): SessionQuestion[] {
  return questions.map((q) => shuffleQuestionChoices(q, randomFn));
}
