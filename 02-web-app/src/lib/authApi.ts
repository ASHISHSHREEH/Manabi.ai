import { API_BASE, API_BASE_HINT } from "@/lib/apiBase";
import { loadAuthToken, saveAuthToken } from "@/lib/storage";
import type {
  AuthUser,
  DailyActivityMap,
  LastPracticeSession,
  ProgressMap,
} from "@/types/question";

export interface AuthPayload {
  token: string;
  user: AuthUser;
}

export interface StudentProgressSnapshot {
  progress: ProgressMap;
  daily_activity: DailyActivityMap;
  daily_target: number;
  profile_name: string;
  exam_dates: Record<string, string>;
  target_exam?: string | null;
  last_session?: LastPracticeSession | null;
  last_backup_at?: string | null;
}

async function authFetch<T>(
  path: string,
  init: RequestInit = {},
  tokenOverride?: string | null
): Promise<T> {
  const token = tokenOverride !== undefined ? tokenOverride : loadAuthToken();
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch {
    // fetch only rejects on network-level failure (server down, DNS, CORS block).
    // Surface an actionable message instead of the browser's opaque "Failed to fetch".
    throw new Error(
      `Can't reach the account server (${API_BASE_HINT}). Make sure the backend is running (npm run dev:all).`
    );
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body?.detail) message = body.detail;
    } catch {
      // ignore non-json error body
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export async function registerAccount(params: {
  email: string;
  password: string;
  display_name: string;
}): Promise<AuthPayload> {
  const data = await authFetch<AuthPayload>(
    "/api/v1/auth/register",
    {
      method: "POST",
      body: JSON.stringify(params),
    },
    null
  );
  saveAuthToken(data.token);
  return data;
}

export async function loginAccount(params: {
  email: string;
  password: string;
}): Promise<AuthPayload> {
  const data = await authFetch<AuthPayload>(
    "/api/v1/auth/login",
    {
      method: "POST",
      body: JSON.stringify(params),
    },
    null
  );
  saveAuthToken(data.token);
  return data;
}

export async function fetchCurrentUser(): Promise<{
  authenticated: boolean;
  user: AuthUser | null;
}> {
  // The httponly session cookie (sent via credentials: "include") is the source of
  // truth, so always ask the server — a valid cookie keeps the session alive even if
  // the localStorage Bearer token is absent (cleared storage, cross-tab, etc.).
  try {
    const res = await authFetch<{ authenticated: boolean; user: AuthUser | null }>(
      "/api/v1/auth/me",
      { method: "GET" }
    );
    if (!res.authenticated) saveAuthToken(null);
    return res;
  } catch {
    return { authenticated: false, user: null };
  }
}

export async function logoutAccount(): Promise<void> {
  const token = loadAuthToken();
  try {
    // ALWAYS hit the server, even when there's no localStorage token: the httponly
    // session cookie (sent via credentials: "include") can still be valid, and skipping
    // the call would leave that server session alive so a refresh logs the user back in.
    // Pass the token when present so the Bearer path is revoked too; otherwise the cookie
    // identifies the session.
    await authFetch<{ ok: boolean }>(
      "/api/v1/auth/logout",
      { method: "POST" },
      token ?? null
    );
  } catch {
    // Network failure: still clear the client token below.
  } finally {
    saveAuthToken(null);
  }
}

export async function fetchStudentProgress(): Promise<StudentProgressSnapshot> {
  return authFetch<StudentProgressSnapshot>("/api/v1/progress/me", {
    method: "GET",
  });
}

export async function recordStudentAnswerApi(params: {
  question_id: string;
  /** The option picked; when sent, the server grades it and ignores is_correct. */
  selected_option_id?: string | null;
  /** Only trusted for self-rated reviews (no option picked). */
  is_correct: boolean;
  date_key: string;
}): Promise<StudentProgressSnapshot> {
  return authFetch<StudentProgressSnapshot>("/api/v1/progress/answer", {
    method: "POST",
    body: JSON.stringify(params),
  });
}

export async function updateStudentSettingsApi(params: {
  display_name?: string;
  daily_target?: number;
  exam_dates?: Record<string, string>;
  last_session?: LastPracticeSession;
  mark_backup?: boolean;
}): Promise<StudentProgressSnapshot> {
  return authFetch<StudentProgressSnapshot>("/api/v1/progress/settings", {
    method: "PATCH",
    body: JSON.stringify(params),
  });
}

export async function resetStudentProgressApi(): Promise<StudentProgressSnapshot> {
  return authFetch<StudentProgressSnapshot>("/api/v1/progress/reset", {
    method: "POST",
  });
}
