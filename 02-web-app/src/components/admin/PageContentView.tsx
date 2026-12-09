"use client";

import { useCallback, useEffect, useState } from "react";
import { Info, RefreshCw, Save } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import type { AdminPageContentItem } from "@/components/admin/types";

interface PageContentViewProps {
  token: string;
}

// Friendly labels for the known keys; falls back to the raw key if the backend adds one
// the frontend doesn't know about yet.
const LABELS: Record<string, string> = {
  "landing.hero.title": "Landing — hero title",
  "landing.hero.subtitle": "Landing — hero subtitle",
  "landing.cta.label": "Landing — call-to-action label",
  "footer.tagline": "Footer — tagline",
  "support.contact": "Support — contact line",
};

export function PageContentView({ token }: PageContentViewProps) {
  const [items, setItems] = useState<AdminPageContentItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const rows = await adminRequest<AdminPageContentItem[]>(
        "/api/v1/admin/page-content",
        token,
      );
      setItems(rows);
      setDrafts(Object.fromEntries(rows.map((r) => [r.key, r.value])));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load page content.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  async function saveKey(key: string) {
    setSavingKey(key);
    setSavedKey(null);
    setError("");
    try {
      const updated = await adminRequest<AdminPageContentItem>(
        `/api/v1/admin/page-content/${key}`,
        token,
        { method: "PUT", body: JSON.stringify({ value: drafts[key] ?? "" }) },
      );
      setItems((prev) => prev.map((r) => (r.key === key ? updated : r)));
      setSavedKey(key);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setSavingKey(null);
    }
  }

  return (
    <div className="max-w-2xl space-y-5">
      <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
        <span>
          Edit reusable copy for app pages. Saved values are stored on the backend, but{" "}
          <strong>are not wired into the student app yet</strong> — this is the authoring
          surface; the student-facing rendering comes in a later increment.
        </span>
      </div>

      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-500">{items.length} editable fields</p>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>

      {error && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
          {error}
        </p>
      )}

      {loading && items.length === 0 ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="admin-card h-28 animate-pulse rounded-2xl" />
          ))}
        </div>
      ) : (
        items.map((item) => {
          const dirty = (drafts[item.key] ?? "") !== item.value;
          return (
            <div key={item.key} className="admin-card rounded-2xl p-5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-semibold text-nav">
                  {LABELS[item.key] ?? item.key}
                </span>
                <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
                  {item.key}
                </code>
              </div>
              <textarea
                value={drafts[item.key] ?? ""}
                maxLength={20_000}
                rows={2}
                onChange={(e) =>
                  setDrafts((d) => ({ ...d, [item.key]: e.target.value }))
                }
                className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none"
              />
              <div className="mt-2 flex items-center justify-between gap-3">
                <span className="text-[11px] text-slate-400">
                  {item.updated_by
                    ? `Last edited by ${item.updated_by}`
                    : "Not yet edited"}
                  {savedKey === item.key && !dirty ? " · saved" : ""}
                </span>
                <button
                  type="button"
                  onClick={() => saveKey(item.key)}
                  disabled={savingKey === item.key || !dirty}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-brand px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingKey === item.key ? "Saving…" : "Save"}
                </button>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
