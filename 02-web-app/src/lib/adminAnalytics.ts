// Pure helpers behind the two admin analytics pages.

export interface DayCounts {
  date: string;
  right: number;
  wrong: number;
  blank?: number;
}

export interface ChartPoint {
  /** First day of the bar, "2026-12-31". */
  date: string;
  label: string;
  right: number;
  wrong: number;
  blank: number;
  /** Percent of the answered questions; null when nothing was answered. */
  accuracy: number | null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function shortDate(dateKey: string): string {
  const [, month, day] = dateKey.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}`;
}

/** One point per day, or per week for long periods: 90 daily bars are unreadable. Weeks are
 *  counted back from the last day, so only the oldest one can be short. */
export function chartPoints(days: DayCounts[]): ChartPoint[] {
  const size = days.length > 31 ? 7 : 1;
  const points: ChartPoint[] = [];
  for (let end = days.length; end > 0; end -= size) {
    const part = days.slice(Math.max(0, end - size), end);
    const sum = (pick: (d: DayCounts) => number) => part.reduce((n, d) => n + pick(d), 0);
    const right = sum((d) => d.right);
    const wrong = sum((d) => d.wrong);
    const first = shortDate(part[0].date);
    points.unshift({
      date: part[0].date,
      label: part.length > 1 ? `${first} to ${shortDate(part[part.length - 1].date)}` : first,
      right,
      wrong,
      blank: sum((d) => d.blank ?? 0),
      accuracy: right + wrong > 0 ? Math.round((right / (right + wrong)) * 1000) / 10 : null,
    });
  }
  return points;
}

/** "3 more than the 30 days before" */
export function comparedWithBefore(now: number, before: number, days: number): string {
  const period = `the ${days} days before`;
  if (now === before) return `Same as ${period}`;
  return `${Math.abs(now - before)} ${now > before ? "more" : "fewer"} than ${period}`;
}

export function percent(value: number | null): string {
  return value === null ? "–" : `${value}%`;
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}
