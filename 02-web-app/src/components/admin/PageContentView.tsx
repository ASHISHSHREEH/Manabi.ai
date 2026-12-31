"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Save } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import type { AdminPageContentItem } from "@/components/admin/types";

interface PageContentViewProps {
  token: string;
}

interface Place {
  label: string;
  where: string;
  /** The website's own text, used while the box is empty. */
  standard: string;
  max: number;
}

// The longest text for each place is checked by the server too (services/page_content.py).
const PLACES: Record<string, Place> = {
  "landing.hero.title": {
    label: "Welcome title",
    where: "Top of Home for visitors who are not signed in",
    standard: "Browse & practice freely, or sign in to track your progress",
    max: 120,
  },
  "landing.hero.subtitle": {
    label: "Welcome text",
    where: "Under the welcome title",
    standard: "Guests can explore all JFT-Basic & JLPT questions with feedback…",
    max: 400,
  },
  "landing.cta.label": {
    label: "Sign-up button",
    where: "The coloured button in the welcome box",
    standard: "Sign Up",
    max: 40,
  },
  "footer.tagline": {
    label: "Line at the bottom of Home",
    where: "Everyone sees it, signed in or not",
    standard: "Nothing",
    max: 200,
  },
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
      setDrafts((d) => ({ ...d, [key]: updated.value }));
      setSavedKey(key);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setSavingKey(null);
    }
  }

  return (
    <div className="max-w-2xl space-y-5">
      <p className="rounded-2xl border border-slate-200 bg-white p-3.5 text-xs text-slate-600">
        Change the texts students read. Empty a box to get the website&apos;s own text back. Your text
        is shown as you write it, in every language.
      </p>

      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-500">{items.length} texts</p>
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
          const place = PLACES[item.key] as Place | undefined;
          const dirty = (drafts[item.key] ?? "") !== item.value;
          return (
            <div key={item.key} className="admin-card rounded-2xl p-5">
              <h2 className="text-sm font-semibold text-nav">{place?.label ?? item.key}</h2>
              {place && <p className="mt-0.5 text-xs text-slate-500">{place.where}</p>}
              <textarea
                value={drafts[item.key] ?? ""}
                maxLength={place?.max ?? 200}
                placeholder={place?.standard}
                aria-label={place?.label ?? item.key}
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
