import type { ExamCatalogItem } from "@/types/question";

export interface MockEstimate {
  questions: number;
  durationSec: number;
}

/**
 * How long a mock will be before it is started. Mirrors `start_attempt` in the backend,
 * which decides the real numbers: a section with too few questions gives up its own
 * minutes, and a shortened mock gets a proportional share of the time.
 */
export function estimateMock(
  exam: ExamCatalogItem | undefined,
  mode: "full" | "section",
  section: string,
  questionLimit?: number
): MockEstimate {
  if (!exam) return { questions: 0, durationSec: 0 };

  if (mode === "section") {
    const sec = exam.sections.find((s) => s.section === section);
    if (!sec) return { questions: 0, durationSec: 0 };
    const questions = Math.min(questionLimit ?? sec.target_count, sec.available_count);
    const durationSec = Math.round((sec.duration_sec * questions) / Math.max(1, sec.target_count));
    return { questions, durationSec: Math.max(180, durationSec) };
  }

  let fullCount = 0;
  let fullSec = 0;
  let available = 0;
  for (const s of exam.sections) {
    const count = Math.min(s.target_count, s.available_count);
    available += s.available_count;
    fullCount += count;
    fullSec += (s.duration_sec * count) / Math.max(1, s.target_count);
  }
  const questions = Math.min(questionLimit ?? fullCount, available);
  const durationSec = Math.round((fullSec * questions) / Math.max(1, fullCount));
  return { questions, durationSec: Math.max(300, durationSec) };
}
