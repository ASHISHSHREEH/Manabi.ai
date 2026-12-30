"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";

const TICK_MS = 200;
const HALFWAY_MS = 2_500;
const CEILING_PCT = 95;

/**
 * Fills by elapsed time, because the server only answers once grading has finished: quick at
 * first, then ever slower, and full only when `done`. It is an estimate, so it shows no number
 * and is hidden from screen readers, which get the text beside it.
 */
export function SubmittingBar({ done }: { done: boolean }) {
  const [elapsedMs, setElapsedMs] = useState(0);
  useEffect(() => {
    const startedAt = Date.now();
    const timer = setInterval(() => setElapsedMs(Date.now() - startedAt), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  return (
    <div aria-hidden="true">
      <Theme theme={neutralTheme} mode="light">
        <ProgressBar
          value={done ? 100 : (CEILING_PCT * elapsedMs) / (elapsedMs + HALFWAY_MS)}
          label="Checking your answers"
          isLabelHidden
          style={{ "--color-accent": "var(--color-brand)" } as CSSProperties}
        />
      </Theme>
    </div>
  );
}
