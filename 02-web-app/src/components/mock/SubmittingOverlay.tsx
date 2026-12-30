"use client";

import { useEffect, useState, type ComponentType } from "react";

/** A quick submit finishes before the card appears, so it does not flash up and vanish. */
export const SHOW_AFTER_MS = 300;
/** How long the full bar stays on screen before the result opens. */
export const FULL_BAR_MS = 500;
const SLOW_AFTER_MS = 10_000;

/** Covers the exam while it is graded. Keep it mounted during the exam, so the bar is ready. */
export function SubmittingOverlay({ open, graded }: { open: boolean; graded: boolean }) {
  // Loaded by hand rather than with next/dynamic: that throws if the download fails, which
  // would crash the exam at the moment of submitting. Here only the bar would be missing.
  const [Bar, setBar] = useState<ComponentType<{ done: boolean }> | null>(null);
  useEffect(() => {
    import("@/components/mock/SubmittingBar")
      .then((m) => setBar(() => m.SubmittingBar))
      .catch(() => {});
  }, []);

  const [stage, setStage] = useState<"hidden" | "shown" | "slow">("hidden");
  useEffect(() => {
    if (!open) return;
    const show = setTimeout(() => setStage("shown"), SHOW_AFTER_MS);
    const slow = setTimeout(() => setStage("slow"), SLOW_AFTER_MS);
    return () => {
      clearTimeout(show);
      clearTimeout(slow);
      setStage("hidden");
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${
        stage === "hidden" ? "" : "bg-slate-900/50"
      }`}
    >
      <div role="status" className="w-full max-w-md">
        {stage !== "hidden" && (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-lg font-semibold text-slate-900">Checking your answers</h3>
            <p className="mb-5 mt-2 text-sm text-slate-600">
              {stage === "slow"
                ? "This is taking longer than usual. Please keep this page open."
                : "Your result will open here in a moment."}
            </p>
            {Bar && <Bar done={graded} />}
          </div>
        )}
      </div>
    </div>
  );
}
