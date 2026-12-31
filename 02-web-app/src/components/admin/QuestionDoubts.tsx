"use client";

import { useState } from "react";
import { AlertTriangle, Check, Pencil } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import { useAdminData } from "@/components/admin/useAdminData";
import type { QuestionDoubt } from "@/components/admin/types";

/** Questions whose answer Ask Manabi AI thinks may be wrong. Nothing when there are none. */
export function QuestionDoubts({ token, onEdit }: { token: string; onEdit: (id: string) => void }) {
  const { data, error: loadError, reload } = useAdminData<QuestionDoubt[]>(
    "/api/v1/admin/questions/doubts",
    token,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function dismiss(id: string) {
    setBusy(true);
    setError("");
    try {
      await adminRequest(`/api/v1/admin/questions/${encodeURIComponent(id)}/doubts/dismiss`, token, {
        method: "POST",
      });
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not work. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const problem = error || loadError;
  if (!problem && !data?.length) return null;
  return (
    <details open className="rounded-2xl border border-amber-200 bg-amber-50">
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-amber-950">
        <AlertTriangle className="mr-1.5 inline h-4 w-4 text-amber-700" aria-hidden="true" />
        {data?.length ?? 0} question{data?.length === 1 ? "" : "s"} to check: Manabi AI doubts the
        answer
      </summary>
      <p className="px-4 pb-3 text-xs text-amber-950">
        The AI can be wrong. Students keep getting your answer either way, and these questions tell
        them the teacher is checking until you decide.
      </p>
      {problem && <p className="px-4 pb-3 text-xs font-medium text-rose-700">{problem}</p>}
      <ul className="max-h-96 divide-y divide-amber-100 overflow-y-auto rounded-b-2xl bg-white">
        {data?.map((d) => (
          <li key={d.question_id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
            <div className="min-w-0 flex-1 basis-64">
              <p className="line-clamp-2 break-words text-sm font-medium text-nav">{d.prompt}</p>
              <p className="mt-0.5 text-xs text-slate-500">
                {d.question_id} · {d.exam_code} · <span className="capitalize">{d.section}</span>
              </p>
              <p className="mt-1.5 break-words text-sm text-slate-700">{d.doubt}</p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => onEdit(d.question_id)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Pencil className="h-3.5 w-3.5" /> Open
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => dismiss(d.question_id)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
              >
                <Check className="h-3.5 w-3.5" /> It is right
              </button>
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}
