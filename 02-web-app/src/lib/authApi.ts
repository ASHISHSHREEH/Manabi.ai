import { backendFetch } from "@/lib/apiFetch";
import type { StudentPreferences } from "@/lib/preferences";
import { reportUnauthorized } from "@/lib/sessionEvents";
import {
  loadAuthToken,
  loadLogoutPending,
  saveAuthToken,
  saveLogoutPending,
} from "@/lib/storage";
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

/** The server answered, but refused the request. */
export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface StudentProgressSnapshot {
  progress: ProgressMap;
  daily_activity: DailyActivityMap;
  daily_target: number;
  profile_name: string;
  exam_dates: Record<string, string>;
  target_exam?: string | null;
  /** Only what the student changed. Missing on servers older than the settings page. */
  preferences?: Partial<StudentPreferences>;
  last_session?: LastPracticeSession | null;
  last_backup_at?: string | null;
}

async function authFetch<T>(
  path: string,
  init: RequestInit = {},
  tokenOverride?: string | null
): Promise<T> {
  const token = tokenOverride !== undefined ? tokenOverride : loadAuthToken();
  const res = await backendFetch(path, {
    ...init,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });

  if (!res.ok) {
    // On the auth endpoints a 401 means "wrong password", not "session over".
    if (res.status === 401 && !path.startsWith("/api/v1/auth/")) reportUnauthorized(token);
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body?.detail) message = body.detail;
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(message, res.status);
  }

  return (await res.json()) as T;
}

export async function registerAccount(params: {
  email: string;
  password: string;
  display_name: string;
}): Promise<AuthPayload> {
  // Let a logout that is still on its way finish first, or it would remove the new cookie.
  await logoutInFlight;
  const data = await authFetch<AuthPayload>(
    "/api/v1/auth/register",
    {
      method: "POST",
      body: JSON.stringify(params),
    },
    null
  );
  saveLogoutPending(false);
  saveAuthToken(data.token);
  return data;
}

export async function loginAccount(params: {
  email: string;
  password: string;
}): Promise<AuthPayload> {
  // Let a logout that is still on its way finish first, or it would remove the new cookie.
  await logoutInFlight;
  const data = await authFetch<AuthPayload>(
    "/api/v1/auth/login",
    {
      method: "POST",
      body: JSON.stringify(params),
    },
    null
  );
  saveLogoutPending(false);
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
  const sentToken = loadAuthToken();
  if (!sentToken && loadLogoutPending()) {
    await sendLogout(null);
    // A login may have finished in the meantime; otherwise the student is logged out.
    if (!loadAuthToken()) return { authenticated: false, user: null };
    return fetchCurrentUser();
  }
  try {
    const res = await authFetch<{ authenticated: boolean; user: AuthUser | null }>(
      "/api/v1/auth/me",
      { method: "GET" },
      sentToken
    );
    // Only drop the token the server rejected: the student may have logged in (and saved
    // a new one) while this check was waiting for the server.
    if (!res.authenticated && loadAuthToken() === sentToken) saveAuthToken(null);
    return res;
  } catch {
    // No answer is not a "no": keep the token so a reload signs the student back in.
    return { authenticated: false, user: null };
  }
}

let logoutInFlight: Promise<void> | null = null;

/** Tell the server to end the session and drop its cookie. Never throws. */
function sendLogout(token: string | null): Promise<void> {
  logoutInFlight ??= authFetch<{ ok: boolean }>("/api/v1/auth/logout", { method: "POST" }, token)
    .then(() => saveLogoutPending(false))
    .catch(() => {
      // Still pending: fetchCurrentUser finishes it on the next visit.
    })
    .finally(() => {
      logoutInFlight = null;
    });
  return logoutInFlight;
}

/**
 * Sign out on this device at once, then end the session on the server. Always contacts the
 * server, even without a saved token, because the httponly cookie may still be valid.
 */
export function logoutAccount(): Promise<void> {
  const token = loadAuthToken();
  saveLogoutPending(true);
  saveAuthToken(null);
  return sendLogout(token);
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

export interface StudentSettingsPatch {
  display_name?: string;
  daily_target?: number;
  exam_dates?: Record<string, string>;
  target_exam?: string;
  last_session?: LastPracticeSession;
  /** Preferences left out keep their saved value. */
  preferences?: Partial<StudentPreferences>;
  mark_backup?: boolean;
}

export async function updateStudentSettingsApi(
  params: StudentSettingsPatch
): Promise<StudentProgressSnapshot> {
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

export interface AccountInfo {
  email: string;
  created_at: string;
  /** Logins still open besides this one. */
  other_devices: number;
}

export async function fetchAccount(): Promise<AccountInfo> {
  return authFetch<AccountInfo>("/api/v1/account", { method: "GET" });
}

/** Also logs out every other device. A wrong current password is an ApiError with status 400. */
export async function changePasswordApi(params: {
  current_password: string;
  new_password: string;
}): Promise<void> {
  await authFetch("/api/v1/account/password", { method: "POST", body: JSON.stringify(params) });
}

export async function changeEmailApi(params: {
  current_password: string;
  new_email: string;
}): Promise<AccountInfo> {
  return authFetch<AccountInfo>("/api/v1/account/email", {
    method: "POST",
    body: JSON.stringify(params),
  });
}

export async function signOutOtherDevicesApi(): Promise<void> {
  await authFetch("/api/v1/account/sign-out-others", { method: "POST" });
}
