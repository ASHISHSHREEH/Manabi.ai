"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { pageInfo } from "@/lib/studentAnswers";

const PAGE_BUTTON =
  "inline-flex cursor-pointer items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40";

/** Previous / next under a long list. Hidden when everything fits on one page. */
export function Pager({
  offset,
  limit,
  total,
  onChange,
}: {
  offset: number;
  limit: number;
  total: number;
  onChange: (offset: number) => void;
}) {
  if (total <= limit && offset === 0) return null;
  const page = pageInfo(offset, limit, total);
  return (
    <div className="mt-4 flex items-center justify-between gap-3">
      <button
        type="button"
        className={PAGE_BUTTON}
        disabled={!page.hasPrevious}
        onClick={() => onChange(Math.max(0, offset - limit))}
      >
        <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" /> Previous
      </button>
      <p className="text-xs tabular-nums text-slate-500">{page.label}</p>
      <button
        type="button"
        className={PAGE_BUTTON}
        disabled={!page.hasNext}
        onClick={() => onChange(offset + limit)}
      >
        Next <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Row of filter buttons, each with its count. */
export function GroupTabs<K extends string>({
  groups,
  counts,
  active,
  onChange,
}: {
  groups: { key: K; label: string }[];
  counts?: Record<K, number>;
  active: K;
  onChange: (key: K) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {groups.map((g) => (
        <button
          key={g.key}
          type="button"
          aria-pressed={active === g.key}
          onClick={() => onChange(g.key)}
          className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
            active === g.key
              ? "bg-brand text-white"
              : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
          }`}
        >
          {g.label}
          {counts && <span className="ml-1.5 tabular-nums opacity-80">{counts[g.key]}</span>}
        </button>
      ))}
    </div>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
      {message}{" "}
      <button type="button" onClick={onRetry} className="cursor-pointer font-bold underline">
        Try again
      </button>
    </p>
  );
}
