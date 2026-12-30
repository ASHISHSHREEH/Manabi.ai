/** How long ago something happened, in short words. */
export function formatAgo(iso: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export type WrongChoice = "none" | "chosen" | "blank" | "unknown";

/** Said under a question when the options alone cannot show what the student did wrong. */
export function wrongChoiceNote(choice: WrongChoice, lastCorrect: boolean): string {
  if (choice === "none") return "";
  if (choice === "blank") {
    return lastCorrect
      ? "Right the last time. Before that, left empty in a mock."
      : "The student left this empty in a mock.";
  }
  if (choice === "unknown") {
    return lastCorrect
      ? "Right the last time. The earlier wrong choice was not saved."
      : "The choice they made was not saved. Only right or wrong is known.";
  }
  return lastCorrect ? "Right the last time. The red choice is an earlier mistake." : "";
}

/** "26–50 of 60", and whether there is a page on either side. */
export function pageInfo(offset: number, limit: number, total: number) {
  const from = total === 0 ? 0 : Math.min(offset + 1, total);
  const to = Math.min(offset + limit, total);
  return {
    label: `${from}–${to} of ${total}`,
    hasPrevious: offset > 0,
    hasNext: offset + limit < total,
  };
}
