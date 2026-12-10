"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Info, RefreshCw } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import type { AppLogItem, AppLogPage } from "@/components/admin/types";

interface AppLogsViewProps {
  token: string;
}

const PAGE_SIZE = 50;

function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function AppLogsView({ token }: AppLogsViewProps) {
  const [items, setItems] = useState<AppLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(
    async (nextOffset: number) => {
      setLoading(true);
      setError("");
      try {
        const page = await adminRequest<AppLogPage>(
          `/api/v1/admin/app-logs?limit=${PAGE_SIZE}&offset=${nextOffset}`,
          token,
        );
        setItems(page.items);
        setTotal(page.total);
        setOffset(nextOffset);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load application logs.");
      } finally {
        setLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    load(0);
  }, [load]);

  const start = total === 0 ? 0 : offset + 1;
  const end = Math.min(offset + PAGE_SIZE, total);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs text-slate-500">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
          <span>
            Server errors only — unhandled exceptions and 5xx responses, newest first.
            Routine client errors (401/403/404) aren&apos;t logged here. History is capped.
          </span>
        </div>
        <button
          type="button"
          onClick={() => load(offset)}
          disabled={loading}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>

      {error && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
          {error}
        </p>
      )}

      {!loading && total === 0 ? (
        <div className="admin-card flex items-center gap-2.5 rounded-2xl p-5 text-sm font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          No server errors recorded. The backend is running clean.
        </div>
      ) : (
        <>
          <p className="text-xs text-slate-500">
            Showing {start}–{end} of {total}
          </p>
          <div className="admin-card overflow-x-auto rounded-2xl">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">When</th>
                  <th className="px-4 py-3 font-semibold">Level</th>
                  <th className="px-4 py-3 font-semibold">Request</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Message</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && items.length === 0 &&
                  Array.from({ length: 5 }).map((_, i) => (
                    <tr key={`sk-${i}`}>
                      {Array.from({ length: 5 }).map((_, c) => (
                        <td key={c} className="px-4 py-3">
                          <div className="h-3.5 w-full max-w-[160px] animate-pulse rounded bg-slate-100" />
                        </td>
                      ))}
                    </tr>
                  ))}
                {items.map((r) => (
                  <tr key={r.id} className="align-top hover:bg-slate-50/80">
                    <td className="whitespace-nowrap px-4 py-3 text-slate-500">
                      {formatWhen(r.created_at)}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700">
                        {r.level}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[12px] text-slate-700">
                      {r.method} {r.path}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-slate-600">{r.status ?? "—"}</td>
                    <td className="px-4 py-3 text-slate-700">{r.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => load(Math.max(0, offset - PAGE_SIZE))}
              disabled={loading || offset === 0}
              className="cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => load(offset + PAGE_SIZE)}
              disabled={loading || end >= total}
              className="cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </>
      )}
    </div>
  );
}
