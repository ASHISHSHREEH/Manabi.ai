import { API_BASE } from "@/lib/apiBase";
import { loadAuthToken } from "@/lib/storage";
import type {
  ExamCatalogItem,
  MockAttemptHistoryItem,
  MockAttemptResult,
  MockAttemptState,
} from "@/types/question";

export type MockBackendMode = "fastapi" | "guest-memory";

interface InMemoryAttemptBundle {
  state: MockAttemptState;
  answerKey: Record<
    string,
    {
      correctOptionId: string;
      explanation: string;
      options: { id: string; text: string; is_correct: boolean; explanation?: string | null }[];
    }
  >;
}

/**
 * Guest mode temporary mock state lives strictly in page memory.
 * Refreshing or leaving the page discards all guest attempts and results.
 */
const guestAttemptStore = new Map<string, InMemoryAttemptBundle>();


async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = loadAuthToken();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.headers ?? {}),
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      const msg = await res.text();
      throw new Error(msg || `API error ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchExamCatalog(): Promise<{
  mode: MockBackendMode;
  exams: ExamCatalogItem[];
}> {
  // Catalog counts come from the backend (/exams). Mock exams are account-only, so
  // there is no guest catalog to synthesize from a client bundle.
  try {
    const exams = await apiFetch<ExamCatalogItem[]>("/api/v1/exams");
    return { mode: "fastapi", exams };
  } catch {
    return { mode: "guest-memory", exams: [] };
  }
}

export async function fetchMockHistory(isAuthenticated: boolean): Promise<{
  mode: MockBackendMode;
  history: MockAttemptHistoryItem[];
}> {
  if (!isAuthenticated) {
    return { mode: "guest-memory", history: [] };
  }
  const history = await apiFetch<MockAttemptHistoryItem[]>("/api/v1/attempts");
  return { mode: "fastapi", history };
}

export async function startMockAttempt(
  params: {
    exam_code: string;
    mode: "full" | "section";
    section?: string;
    question_limit?: number;
  },
  isAuthenticated: boolean
): Promise<{ backend: MockBackendMode; attempt: MockAttemptState }> {
  // Mock exams are account-only. The authoritative, answer-protected attempt is created
  // and graded in FastAPI + Neon; guests are gated in the UI before reaching here. This
  // keeps the mock-exam answer key entirely server-side.
  if (!isAuthenticated) {
    throw new Error("Please sign in to take a mock exam.");
  }
  const attempt = await apiFetch<MockAttemptState>("/api/v1/attempts", {
    method: "POST",
    body: JSON.stringify(params),
  });
  return { backend: "fastapi", attempt };
}

export async function saveMockAnswer(
  backend: MockBackendMode,
  attemptId: string,
  questionId: string,
  payload: {
    selected_option_id: string | null;
    marked_for_review: boolean;
    time_spent_sec: number;
  }
): Promise<void> {
  if (backend === "fastapi") {
    await apiFetch(`/api/v1/attempts/${attemptId}/answers/${questionId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
    return;
  }

  const bundle = guestAttemptStore.get(attemptId);
  if (!bundle) return;
  bundle.state.questions = bundle.state.questions.map((q) =>
    q.question_id === questionId
      ? {
          ...q,
          selected_option_id: payload.selected_option_id,
          marked_for_review: payload.marked_for_review,
          time_spent_sec: Math.max(q.time_spent_sec, payload.time_spent_sec),
        }
      : q
  );
}

export async function submitMockAttempt(
  backend: MockBackendMode,
  attemptState: MockAttemptState,
  totalTimeSec: number
): Promise<MockAttemptResult> {
  if (backend === "fastapi") {
    return apiFetch<MockAttemptResult>(
      `/api/v1/attempts/${attemptState.id}/submit`,
      {
        method: "POST",
        body: JSON.stringify({ total_time_sec: totalTimeSec }),
      }
    );
  }

  // Unreachable for guests: they cannot start an attempt (see startMockAttempt).
  throw new Error("Please sign in to take a mock exam.");
}

export async function fetchAttemptResults(
  backend: MockBackendMode,
  attemptId: string
): Promise<MockAttemptResult | null> {
  if (backend === "fastapi") {
    try {
      return await apiFetch<MockAttemptResult>(`/api/v1/attempts/${attemptId}/results`);
    } catch {
      return null;
    }
  }
  return null;
}
