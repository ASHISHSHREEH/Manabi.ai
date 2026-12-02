import { loadAuthToken } from "@/lib/storage";
import type { PracticeGrade, Question, QuestionMeta } from "@/types/question";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") || "http://127.0.0.1:8000";

/**
 * Deterministic backend option id for a client choice. The seeder assigns option ids
 * as `${questionId}::opt-${originalIndex}` in the CSV choice order, so the client can
 * reference an option for grading without ever knowing which one is correct.
 */
export function optionIdFor(questionId: string, originalIndex: number): string {
  return `${questionId}::opt-${originalIndex}`;
}

async function practiceFetch<T>(
  path: string,
  body?: unknown,
  method: "GET" | "POST" = "POST"
): Promise<T> {
  const token = loadAuthToken();
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { detail?: string };
      if (data?.detail) message = data.detail;
    } catch {
      // non-JSON error body
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

/**
 * Grade a single practice/flashcard answer on the backend (authoritative). Returns the
 * answer key for THAT question only, and only after the learner commits an answer or
 * explicitly reveals (selectedOptionId === null). Guests and students both use this;
 * persistence of student progress stays in the separate /progress/answer path.
 */
export function gradePracticeAnswer(
  questionId: string,
  selectedOptionId: string | null
): Promise<PracticeGrade> {
  return practiceFetch<PracticeGrade>("/api/v1/practice/grade", {
    question_id: questionId,
    selected_option_id: selectedOptionId,
  });
}

export interface PracticeSessionParams {
  exam_code: string;
  section?: string;
  limit?: number;
  missed_only?: boolean;
}

/** Fetch an answer-free batch of questions from the backend (rate-limited, no bulk export). */
export function fetchPracticeSession(
  params: PracticeSessionParams
): Promise<{ exam_code: string; section: string; questions: Question[] }> {
  return practiceFetch("/api/v1/practice/session", params);
}

/**
 * Content-free index (id/exam/section) of every active question, for the client's own
 * coverage/progress analytics. Carries no prompts or answers.
 */
export function fetchQuestionIndex(): Promise<QuestionMeta[]> {
  return practiceFetch<QuestionMeta[]>("/api/v1/practice/index", undefined, "GET");
}
