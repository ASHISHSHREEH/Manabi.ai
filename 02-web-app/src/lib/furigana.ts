/** Hiragana to print above `text.slice(start, end)`. */
export interface FuriganaRun {
  start: number;
  end: number;
  reading: string;
}

const MARK_RE = /\{([^|{}]+)\|([^{}]+)\}/g;

function parseMarked(marked: string): { plain: string; runs: FuriganaRun[] } {
  const runs: FuriganaRun[] = [];
  let plain = "";
  let last = 0;
  for (const m of marked.matchAll(MARK_RE)) {
    plain += marked.slice(last, m.index);
    runs.push({ start: plain.length, end: plain.length + m[1].length, reading: m[2] });
    plain += m[1];
    last = m.index + m[0].length;
  }
  return { plain: plain + marked.slice(last), runs };
}

/**
 * Where to print furigana in `text`. `marked` is the backend's full text with readings
 * written as {漢字|かんじ}; `text` may be only some of its lines, in order, because listening
 * questions hide the dialogue. A line that isn't in `marked` as written gets no furigana.
 */
export function furiganaRuns(text: string, marked?: string | null): FuriganaRun[] {
  if (!marked) return [];
  const { plain, runs } = parseMarked(marked);
  const found: FuriganaRun[] = [];
  let textPos = 0;
  let searchFrom = 0;
  for (const line of text.split("\n")) {
    const at = line ? plain.indexOf(line, searchFrom) : -1;
    if (at >= 0) {
      const shift = textPos - at;
      for (const r of runs) {
        if (r.start >= at && r.end <= at + line.length) {
          found.push({ ...r, start: r.start + shift, end: r.end + shift });
        }
      }
      searchFrom = at + line.length;
    }
    textPos += line.length + 1;
  }
  return found;
}
