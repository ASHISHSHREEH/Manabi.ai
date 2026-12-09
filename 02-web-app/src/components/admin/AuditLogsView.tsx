"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, RefreshCw, Search } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import type { AdminActivityLogItem, AdminActivityLogPage } from "@/components/admin/types";

interface AuditLogsViewProps {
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
  });
}

function toCsv(rows: AdminActivityLogItem[]): string {
  const header = ["time", "actor", "action", "resource_type", "resource_id", "summary"];
  const esc = (v: string) => {
    const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const lines = rows.map((r) =>
    [
      r.created_at,
      r.actor_email ?? "",
      r.action,
      r.resource_type ?? "",
      r.resource_id ?? "",
      r.summary,
    ]
      .map((v) => esc(String(v)))
      .join(","),
  );
  return [header.join(","), ...lines].join("\n");
}

export function AuditLogsView({ token }: AuditLogsViewProps) {
  const [items, setItems] = useState<AdminActivityLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [query, setQuery] = useState("");
  const [applied, setApplied] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(
    async (nextOffset: number, q: string) => {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({
          limit: String(PAGE_SIZE),
          offset: String(nextOffset),
        });
        if (q.trim()) params.set("q", q.trim());
        const page = await adminRequest<AdminActivityLogPage>(
          `/api/v1/admin/activity-logs?${params.toString()}`,
          token,
        );
        setItems(page.items);
        setTotal(page.total);
        setOffset(nextOffset);
        setApplied(q.trim());
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load activity logs.");
      } finally {
        setLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    load(0, "");
  }, [load]);

  function exportCsv() {
    const blob = new Blob([toCsv(items)], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `manabi-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const start = total === 0 ? 0 : offset + 1;
  const end = Math.min(offset + PAGE_SIZE, total);

  return (
    <div className="space-y-4">
      <p className="text-xs text-white/50">
        Append-only audit trail of administrator actions. Showing {start}–{end} of {total}.
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          load(0, query);
        }}
        className="flex flex-wrap items-center gap-3"
      >
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search actor or summary"
            className="w-full rounded-xl border border-white/15 bg-white/5 py-2 pl-9 pr-3 text-sm text-white placeholder-white/40 focus:border-indigo-400 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          className="cursor-pointer rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-500/20"
        >
          Search
        </button>
        <button
          type="button"
          onClick={() => load(offset, applied)}
          disabled={loading}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-white/80 hover:bg-white/10 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
        <button
          type="button"
          onClick={exportCsv}
          disabled={items.length === 0}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-white/80 hover:bg-white/10 disabled:opacity-40"
          title="Export the current page as CSV"
        >
          <Download className="h-3.5 w-3.5" /> Export page
        </button>
      </form>

      {error && (
        <p className="rounded-xl border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-200">
          {error}
        </p>
      )}

      <div className="glass-card overflow-x-auto rounded-2xl">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-white/10 bg-white/[0.03] text-xs uppercase tracking-wide text-white/50">
            <tr>
              <th className="px-4 py-3 font-semibold">When</th>
              <th className="px-4 py-3 font-semibold">Admin</th>
              <th className="px-4 py-3 font-semibold">Action</th>
              <th className="px-4 py-3 font-semibold">Resource</th>
              <th className="px-4 py-3 font-semibold">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {items.map((r) => (
              <tr key={r.id} className="align-top hover:bg-white/[0.03]">
                <td className="whitespace-nowrap px-4 py-3 text-white/55">
                  {formatWhen(r.created_at)}
                </td>
                <td className="px-4 py-3 text-white/80">{r.actor_email ?? "—"}</td>
                <td className="px-4 py-3">
                  <span className="rounded-md border border-indigo-400/25 bg-indigo-500/15 px-2 py-0.5 text-xs font-semibold text-indigo-200">
                    {r.action}
                  </span>
                </td>
                <td className="px-4 py-3 text-white/55">
                  {r.resource_type ?? "—"}
                  {r.resource_id ? ` · ${r.resource_id}` : ""}
                </td>
                <td className="px-4 py-3 text-white/80">{r.summary}</td>
              </tr>
            ))}
            {items.length === 0 && !loading && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-sm text-white/40">
                  No activity recorded yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => load(Math.max(0, offset - PAGE_SIZE), applied)}
          disabled={loading || offset === 0}
          className="cursor-pointer rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/80 hover:bg-white/10 disabled:opacity-40"
        >
          Previous
        </button>
        <button
          type="button"
          onClick={() => load(offset + PAGE_SIZE, applied)}
          disabled={loading || end >= total}
          className="cursor-pointer rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/80 hover:bg-white/10 disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </div>
  );
}
