"use client";

import { useEffect, useState, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import type { ChartPoint } from "@/lib/adminAnalytics";

const RANGES = [7, 30, 90] as const;

/** Colour per outcome, the same on both analytics pages. */
export const OUTCOMES = [
  { key: "right", label: "Right", color: "#4f46e5" },
  { key: "wrong", label: "Wrong", color: "#eb6834" },
  { key: "blank", label: "Left blank in a mock", color: "#cbd5e1" },
] as const;

export const AXIS_TICK = { fontSize: 11, fill: "#64748b" };

/** Loads an analytics page for a period. `isCurrent` tells whether the answer has the shape
 *  this page needs: the website can be updated minutes before the server is. */
export function useAnalytics<T>(path: string, token: string, isCurrent: (data: T) => boolean) {
  const [data, setData] = useState<T | null>(null);
  const [days, setDays] = useState<number>(30);
  const [reloads, setReloads] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    // A slow answer for a period the admin has already clicked away from is dropped.
    let wanted = true;
    setLoading(true);
    setError("");
    adminRequest<T>(`${path}?days=${days}`, token)
      .then((d) => {
        if (!wanted) return;
        if (isCurrent(d)) setData(d);
        else setError("The server is still updating. Try again in a few minutes.");
      })
      .catch((e) => {
        if (wanted) setError(e instanceof Error ? e.message : "Could not load the numbers.");
      })
      .finally(() => {
        if (wanted) setLoading(false);
      });
    return () => {
      wanted = false;
    };
    // isCurrent is a constant check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, token, days, reloads]);

  return { data, days, setDays, loading, error, reload: () => setReloads((n) => n + 1) };
}

export function Pill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`cursor-pointer rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
        active
          ? "border-brand bg-brand text-white"
          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
      }`}
    >
      {children}
    </button>
  );
}

export function AnalyticsToolbar({
  days,
  setDays,
  loading,
  error,
  reload,
}: {
  days: number;
  setDays: (days: number) => void;
  loading: boolean;
  error: string;
  reload: () => void;
}) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5" role="group" aria-label="Period">
          {RANGES.map((r) => (
            <Pill key={r} active={days === r} onClick={() => setDays(r)}>
              {r} days
            </Pill>
          ))}
        </div>
        <button
          type="button"
          onClick={reload}
          disabled={loading}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700"
        >
          {error}
        </p>
      )}
    </>
  );
}

export function LoadingCards() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="admin-card h-32 animate-pulse rounded-2xl" />
      ))}
    </div>
  );
}

export function NumberCard({ title, value, note }: { title: string; value: string; note: string }) {
  return (
    <div className="admin-card rounded-2xl p-5">
      <p className="text-xs font-semibold text-slate-500">{title}</p>
      <p className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">{value}</p>
      <p className="mt-1.5 text-xs text-slate-600">{note}</p>
    </div>
  );
}

export function Panel({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="admin-card min-w-0 rounded-2xl p-5 sm:p-6">
      <h2 className="text-sm font-bold text-nav">{title}</h2>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-slate-500">{children}</p>;
}

export function Bar({ share, className = "bg-brand" }: { share: number; className?: string }) {
  return (
    <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-100">
      <div
        className={`h-2 rounded-full ${className}`}
        style={{ width: `${Math.min(100, Math.max(0, share * 100))}%` }}
      />
    </div>
  );
}

/** Rows a long list shows before "Show all". */
export const ROWS = 8;

export function ShowAll({
  total,
  open,
  onToggle,
}: {
  total: number;
  open: boolean;
  onToggle: (open: boolean) => void;
}) {
  if (total <= ROWS) return null;
  return (
    <button
      type="button"
      onClick={() => onToggle(!open)}
      aria-expanded={open}
      className="mt-4 cursor-pointer text-xs font-semibold text-brand hover:underline"
    >
      {open ? "Show fewer" : `Show all ${total}`}
    </button>
  );
}

export function TooltipBox({ point, children }: { point: ChartPoint; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 shadow-sm">
      <p className="font-semibold text-slate-900">{point.label}</p>
      {children}
    </div>
  );
}

/** recharts measures the page, so charts are drawn only in the browser. */
export function useMounted(): boolean {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}
