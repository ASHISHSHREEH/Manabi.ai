// Pure, timezone-correct exam-countdown logic — extracted so it can be unit-tested
// (the component just renders the result). The dashboard countdown must follow the
// student's nearest UPCOMING exam date, independent of which practice level tab they're
// on, and must agree with the init logic in QuizApp.

const TOKYO_TZ = "Asia/Tokyo";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Today's calendar date in Asia/Tokyo as "YYYY-MM-DD".
 *  Uses the exam timezone (JLPT/JFT are Japan-scheduled) rather than the browser's, and
 *  NOT toISOString() (that is UTC — off by a day for users before 09:00 JST). */
export function tokyoToday(now: Date): string {
  return now.toLocaleDateString("en-CA", { timeZone: TOKYO_TZ });
}

/** Midnight-UTC epoch for a "YYYY-MM-DD" string, so day differences are whole numbers
 *  and independent of the running machine's timezone. */
function toUtcDay(s: string): number {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function wholeDaysBetween(fromDate: string, toDate: string): number {
  return Math.round((toUtcDay(toDate) - toUtcDay(fromDate)) / 86_400_000);
}

export type CountdownResult =
  | { status: "upcoming"; exam: string; date: string; daysLeft: number }
  | { status: "past" } // dates exist, but all are in the past
  | { status: "none" }; // no valid dates set at all

/**
 * Resolve the countdown from the student's exam dates.
 * - "upcoming": the nearest date that is today or later (daysLeft 0 = today).
 * - "past": they set date(s), but every one is already behind us -> prompt "set next".
 * - "none": no valid dates at all -> first-time "set target" prompt.
 * `now` is passed in (not read from the clock) so the logic is deterministic & testable.
 */
export function resolveCountdown(
  examDates: Record<string, string> | null | undefined,
  now: Date,
): CountdownResult {
  const entries = Object.entries(examDates ?? {}).filter(
    ([, d]) => typeof d === "string" && DATE_RE.test(d),
  );
  if (entries.length === 0) return { status: "none" };

  const today = tokyoToday(now);
  const upcoming = entries
    .filter(([, d]) => d >= today) // string compare is valid for YYYY-MM-DD
    .sort((a, b) => a[1].localeCompare(b[1]));

  if (upcoming.length === 0) return { status: "past" };

  const [exam, date] = upcoming[0];
  return { status: "upcoming", exam, date, daysLeft: wholeDaysBetween(today, date) };
}
