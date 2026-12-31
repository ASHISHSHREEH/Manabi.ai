import { backendFetch } from "@/lib/apiFetch";
import { reportUnauthorized } from "@/lib/sessionEvents";
import { loadAuthToken } from "@/lib/storage";

export interface TutorExplanation {
  /** Empty when the student chose correctly. */
  your_choice: string;
  correct_choice: string;
  remember: string;
  /** The AI thinks the question itself may be wrong; the admins have been told. */
  needs_check: boolean;
}

// The server waits in line up to 65 seconds for Google's limit per minute, then one last answer.
const TIMEOUT_MS = 95_000;

// Closing and reopening the box shows the same answer, and never asks twice at once.
const asked = new Map<string, Promise<TutorExplanation>>();

export function explainQuestion(
  attemptId: string,
  questionId: string,
  language: string
): Promise<TutorExplanation> {
  const key = `${attemptId}|${questionId}|${language}`;
  const earlier = asked.get(key);
  if (earlier) return earlier;
  const request = send(attemptId, questionId, language);
  asked.set(key, request);
  request.catch(() => asked.delete(key));
  return request;
}

async function send(
  attemptId: string,
  questionId: string,
  language: string
): Promise<TutorExplanation> {
  const token = loadAuthToken();
  const res = await backendFetch(
    "/api/v1/tutor/explain",
    {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        attempt_id: attemptId,
        question_id: questionId,
        language,
      }),
    },
    TIMEOUT_MS
  );
  if (res.ok) return (await res.json()) as TutorExplanation;
  if (res.status === 401) reportUnauthorized(token);
  const body = (await res.json().catch(() => null)) as { detail?: unknown } | null;
  throw new Error(
    typeof body?.detail === "string"
      ? body.detail
      : "Manabi AI could not answer this time. Please try again."
  );
}
