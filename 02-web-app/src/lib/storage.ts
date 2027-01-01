// A relative path, because the unit tests load this file without the "@/" alias.
import { DEFAULT_PREFERENCES } from "./preferences.ts";
import type { ProgressMap, StudyTask, UserStudyState } from "@/types/question";

export const AUTH_TOKEN_KEY = "manabi-auth-token-v1";
const LOGOUT_PENDING_KEY = "manabi-logout-pending-v1";

export const DEFAULT_EXAM_DATES: Record<string, string> = {};

export const DEFAULT_GUEST_NAME = "Guest";

export const DEFAULT_TASKS: StudyTask[] = [
  {
    id: "task-jft-sample",
    title: "Take official JFT-Basic sample test & log baseline",
    due: "Phase 0",
    done: false,
  },
  {
    id: "task-n2-vocab",
    title: "Drill 20 JLPT N2 questions in Practice Mode",
    due: "Today",
    done: false,
  },
  {
    id: "task-n3-review",
    title: "Review missed N3 grammar & kanji readings",
    due: "This week",
    done: false,
  },
];

export const DEFAULT_STUDY_STATE: UserStudyState = {
  dailyActivity: {},
  dailyTarget: 20,
  tasks: DEFAULT_TASKS,
  profileName: DEFAULT_GUEST_NAME,
  examDates: DEFAULT_EXAM_DATES,
  preferences: DEFAULT_PREFERENCES,
};

/** Return local calendar date in YYYY-MM-DD format. */
export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Auth session token persistence ONLY.
 * Guest quiz answers, mock results, and progress are NEVER written to localStorage.
 */
export function loadAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(AUTH_TOKEN_KEY) || null;
  } catch {
    return null;
  }
}

export function saveAuthToken(token: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!token) {
      window.localStorage.removeItem(AUTH_TOKEN_KEY);
    } else {
      window.localStorage.setItem(AUTH_TOKEN_KEY, token);
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * True while a logout still has to reach the server. The session cookie is httponly, so only
 * the server can remove it; without this note, an unreachable server at logout would sign the
 * student back in on the next visit.
 */
export function loadLogoutPending(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(LOGOUT_PENDING_KEY) !== null;
  } catch {
    return false;
  }
}

export function saveLogoutPending(pending: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (pending) window.localStorage.setItem(LOGOUT_PENDING_KEY, "1");
    else window.localStorage.removeItem(LOGOUT_PENDING_KEY);
  } catch {
    // Ignore storage errors
  }
}

const PICKED_LEVEL_KEY = "manabi-picked-level-v1";

/**
 * The level picked in this tab, so a reload stays on it. Session storage on purpose: a new
 * visit starts on the student's main level again.
 */
export function loadPickedLevel(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(PICKED_LEVEL_KEY);
  } catch {
    return null;
  }
}

export function savePickedLevel(level: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (level) window.sessionStorage.setItem(PICKED_LEVEL_KEY, level);
    else window.sessionStorage.removeItem(PICKED_LEVEL_KEY);
  } catch {
    // Ignore storage errors
  }
}

/** Build a clean JSON backup payload from an authenticated student's active state. */
export function buildBackupJson(progress: ProgressMap, studyState: UserStudyState): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      progress,
      studyState,
    },
    null,
    2
  );
}

/** One list per bell: saving drops whatever that bell no longer shows. */
export type NotificationFeed = "student" | "admin";

const SEEN_NOTIFICATIONS_KEY: Record<NotificationFeed, string> = {
  student: "manabi-seen-notifications-v1",
  admin: "manabi-admin-seen-notifications-v1",
};

/** Notifications already looked at on this device (see notificationKey). UI state only. */
export function loadSeenNotifications(feed: NotificationFeed): string[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(SEEN_NOTIFICATIONS_KEY[feed]) ?? "[]");
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function saveSeenNotifications(feed: NotificationFeed, keys: string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SEEN_NOTIFICATIONS_KEY[feed], JSON.stringify(keys));
  } catch {
    // Ignore storage errors
  }
}
