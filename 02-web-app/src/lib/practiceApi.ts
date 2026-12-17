import { API_BASE } from "@/lib/apiBase";
import { loadAuthToken } from "@/lib/storage";
import type { PracticeGrade, Question, QuestionMeta } from "@/types/question";

/**
 * Deterministic backend option id for a client choice. The seeder assigns option ids
 * as `${questionId}::opt-${originalIndex}` in the CSV choice order, so the client can
 * reference an option for grading without ever knowing which one is correct.
 */
export function optionIdFor(questionId: string, originalIndex: number): string {
  return `${questionId}::opt-${originalIndex}`;
}

/**
 * Grade tokens issued with each served question (question id -> token). The backend only
 * grades a question the client was actually served, so the token is echoed back in the
 * X-Practice-Token header. Kept in memory: a reload starts a fresh session anyway.
 */
const gradeTokens = new Map<string, string>();

async function practiceFetch<T>(
  path: string,
  body?: unknown,
  method: "GET" | "POST" = "POST",
  extraHeaders: Record<string, string> = {}
): Promise<T> {
  const token = loadAuthToken();
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extraHeaders,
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
  const gradeToken = gradeTokens.get(questionId);
  return practiceFetch<PracticeGrade>(
    "/api/v1/practice/grade",
    { question_id: questionId, selected_option_id: selectedOptionId },
    "POST",
    gradeToken ? { "X-Practice-Token": gradeToken } : {}
  );
}

export interface PracticeSessionParams {
  exam_code: string;
  section?: string;
  limit?: number;
  missed_only?: boolean;
}

/** Fetch an answer-free batch of questions from the backend (rate-limited, no bulk export). */
export async function fetchPracticeSession(
  params: PracticeSessionParams
): Promise<{ exam_code: string; section: string; questions: Question[] }> {
  const session = await practiceFetch<{
    exam_code: string;
    section: string;
    questions: (Question & { grade_token?: string | null })[];
  }>("/api/v1/practice/session", params);
  const questions = session.questions.map(({ grade_token, ...q }) => {
    if (grade_token) gradeTokens.set(q.id, grade_token);
    return q;
  });
  return { ...session, questions };
}

/**
 * Content-free index (id/exam/section) of every active question, for the client's own
 * coverage/progress analytics. Carries no prompts or answers.
 */
export function fetchQuestionIndex(): Promise<QuestionMeta[]> {
  return practiceFetch<QuestionMeta[]>("/api/v1/practice/index", undefined, "GET");
}
