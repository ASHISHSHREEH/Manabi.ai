import type { ReactNode } from "react";
import { furiganaRuns, type FuriganaRun } from "@/lib/furigana";

/** `text.slice(from, to)` with the furigana that falls inside it. */
export function renderFurigana(
  text: string,
  runs: FuriganaRun[],
  from = 0,
  to = text.length
): ReactNode[] {
  const nodes: ReactNode[] = [];
  let pos = from;
  for (const run of runs) {
    if (run.start < from || run.end > to) continue;
    nodes.push(
      text.slice(pos, run.start),
      <ruby key={run.start}>
        {text.slice(run.start, run.end)}
        <rt>{run.reading}</rt>
      </ruby>
    );
    pos = run.end;
  }
  nodes.push(text.slice(pos, to));
  return nodes;
}

/** Question text with hiragana above the kanji the backend marked; plain text without it. */
export function FuriganaText({ text, marked }: { text: string; marked?: string | null }) {
  return <>{renderFurigana(text, furiganaRuns(text, marked))}</>;
}
