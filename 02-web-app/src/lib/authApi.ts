import { loadAuthToken, saveAuthToken } from "@/lib/storage";
import type {
  AuthUser,
  DailyActivityMap,
  LastPracticeSession,
  ProgressMap,
} from "@/types/question";

export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") || "http://127.0.0.1:8000";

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
      `Can't reach the account server at ${API_BASE}. Make sure the backend is running.`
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
    if (token) {
      await authFetch<{ ok: boolean }>(
        "/api/v1/auth/logout",
        { method: "POST" },
        token
      );
    }
  } catch {
    // Always clear client session token even if network fails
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
