import type { Locale } from "@/lib/i18n";

export type TextSize = "normal" | "large" | "xlarge";
export type AvatarColor = "indigo" | "sky" | "emerald" | "amber" | "rose" | "slate";
export type AvatarIcon = "" | "sakura" | "fuji" | "cat" | "panda" | "fox" | "onigiri";

/** What a student can change on the settings page. The backend accepts exactly these values. */
export interface StudentPreferences {
  /** Missing until the student picks a language while signed in. */
  language?: Locale;
  furigana: boolean;
  text_size: TextSize;
  /** Questions in one practice run. */
  session_size: number;
  avatar_color: AvatarColor;
  avatar_icon: AvatarIcon;
}

export const DEFAULT_PREFERENCES: StudentPreferences = {
  furigana: true,
  text_size: "normal",
  session_size: 20,
  avatar_color: "indigo",
  avatar_icon: "",
};

export const TEXT_SIZES: TextSize[] = ["normal", "large", "xlarge"];
export const SESSION_SIZES = [10, 20, 30, 40];

/** The server only stores what was changed; everything else follows the defaults. */
export function withDefaults(saved?: Partial<StudentPreferences> | null): StudentPreferences {
  return { ...DEFAULT_PREFERENCES, ...saved };
}

/** Lowest and highest daily goal the backend accepts. */
export const DAILY_GOAL = { min: 5, max: 200 };

/** A typed daily goal, or null when it is not a whole number in range. */
export function parseDailyGoal(typed: string): number | null {
  if (!/^\d{1,3}$/.test(typed.trim())) return null;
  const goal = Number(typed);
  return goal >= DAILY_GOAL.min && goal <= DAILY_GOAL.max ? goal : null;
}

/** While a year is being typed, a date field reports years such as 0002 and 0202. */
export function isFinishedDate(value: string): boolean {
  return /^2\d{3}-\d{2}-\d{2}$/.test(value);
}

export interface LandingSignals {
  /** The main level chosen in settings. */
  main?: string | null;
  lastStudied?: string | null;
  nextExam?: string | null;
}

/** The level to open the site on, or null when nothing is known about the student yet. */
export function landingLevel(
  { main, lastStudied, nextExam }: LandingSignals,
  known: ReadonlySet<string>
): string | null {
  return [main, lastStudied, nextExam].find((level) => level && known.has(level)) ?? null;
}
