import { API_BASE } from "@/lib/apiBase";
import { backendFetch } from "@/lib/apiFetch";
import { reportUnauthorized } from "@/lib/sessionEvents";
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


// Counted from when the request is sent: waiting for a sleeping backend happens first, in
// backendFetch. Calls that create or grade an attempt do more work and get longer.
const DEFAULT_TIMEOUT_MS = 20_000;

async function apiFetch<T>(
  path: string,
  init?: RequestInit,
  opts?: { timeoutMs?: number }
): Promise<T> {
  const token = loadAuthToken();
  const res = await backendFetch(
    path,
    {
      ...init,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.headers ?? {}),
      },
    },
    opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS
  );
  if (!res.ok) {
    if (res.status === 401) reportUnauthorized(token);
    // Show the server's sentence, not the raw {"detail": "..."} around it.
    const body = (await res.json().catch(() => null)) as { detail?: unknown } | null;
    throw new Error(
      typeof body?.detail === "string" ? body.detail : `Request failed (${res.status})`
    );
  }
  return (await res.json()) as T;
}

export async function fetchExamCatalog(): Promise<{
  mode: MockBackendMode;
  exams: ExamCatalogItem[];
}> {
  // Catalog counts come from the backend (/exams). Mock exams are account-only, so
  // there is no guest catalog to synthesize from a client bundle.
  try {
    const exams = await apiFetch<ExamCatalogItem[]>(
      "/api/v1/exams",
      undefined,
      // Bounded so the lobby isn't stuck indefinitely before falling back.
      { timeoutMs: 12_000 }
    );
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
  // A failed history must not keep the exam list from loading beside it.
  const history = await apiFetch<MockAttemptHistoryItem[]>("/api/v1/attempts").catch(() => []);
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
  const attempt = await apiFetch<MockAttemptState>(
    "/api/v1/attempts",
    {
      method: "POST",
      body: JSON.stringify(params),
    },
    // Creating an attempt builds the question set server-side — give it room so it
    // doesn't abort mid-start.
    { timeoutMs: 45_000 }
  );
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
      },
      // Grading is the one call a student absolutely cannot lose — never abort it early.
      { timeoutMs: 45_000 }
    );
  }

  // Unreachable for guests: they cannot start an attempt (see startMockAttempt).
  throw new Error("Please sign in to take a mock exam.");
}

export async function resumeMockAttempt(
  attemptId: string
): Promise<MockAttemptState> {
  // Re-arms the server clock from the frozen remaining time and returns the full
  // runner state (answers + flags + remaining_sec) so the student drops straight back in.
  return apiFetch<MockAttemptState>(
    `/api/v1/attempts/${attemptId}/resume`,
    { method: "POST" },
    { timeoutMs: 45_000 }
  );
}

export async function discardMockAttempt(attemptId: string): Promise<void> {
  await apiFetch(`/api/v1/attempts/${attemptId}/abandon`, { method: "POST" });
}

/**
 * Freeze the exam clock when the student leaves a live mock. Fired from the Exit
 * button, when the tab is hidden, and on page unload — so it must survive a page
 * that is tearing down. We use `keepalive` instead of the shared apiFetch (whose
 * AbortController timeout would cancel an in-flight unload request) and swallow
 * errors: a missed pause is a soft degradation, not something to surface.
 */
export function pauseMockAttemptBeacon(attemptId: string): void {
  try {
    const token = loadAuthToken();
    void fetch(`${API_BASE}/api/v1/attempts/${attemptId}/pause`, {
      method: "POST",
      keepalive: true,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    }).catch(() => {});
  } catch {
    /* best-effort: never let a pause attempt break teardown */
  }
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
