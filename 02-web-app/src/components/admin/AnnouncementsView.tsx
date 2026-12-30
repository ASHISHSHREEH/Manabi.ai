"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import {
  Eye,
  EyeOff,
  Megaphone,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import type { AdminAnnouncement } from "@/components/admin/types";
import {
  HEX_COLOR,
  customTone,
  inkOn,
  sameTone,
  usedTones,
  type CustomTone,
} from "@/lib/announcementTone";

// The preview brings in Astryx, so it only loads with the form.
const AnnouncementBanner = dynamic(
  () => import("@/components/layout/AnnouncementBanner").then((m) => m.AnnouncementBanner),
  { ssr: false },
);

interface AnnouncementsViewProps {
  token: string;
  /** Called after every saved change. */
  onChanged: () => void;
}

type Level = AdminAnnouncement["level"];
type Audience = AdminAnnouncement["audience"];

const LEVELS: { value: Level; label: string }[] = [
  { value: "info", label: "Info" },
  { value: "warning", label: "Warning" },
  { value: "success", label: "Success" },
];

const AUDIENCES: { value: Audience; label: string; who: string }[] = [
  { value: "students", label: "Students", who: "students" },
  { value: "admins", label: "Admins only", who: "admins" },
  { value: "everyone", label: "Students and admins", who: "students and admins" },
];

const NEW_TONE: CustomTone = { name: "", color: "#7c3aed" };

interface Draft {
  title: string;
  body: string;
  level: Level;
  custom: CustomTone | null; // replaces level when set
  audience: Audience;
  is_published: boolean;
  starts_at: string; // datetime-local value ("" = none)
  ends_at: string;
}

const EMPTY_DRAFT: Draft = {
  title: "",
  body: "",
  level: "info",
  custom: null,
  audience: "students",
  is_published: false,
  starts_at: "",
  ends_at: "",
};

const LEVEL_STYLE: Record<Level, string> = {
  info: "border-sky-200 bg-sky-50 text-sky-700",
  warning: "border-amber-200 bg-amber-50 text-amber-700",
  success: "border-emerald-200 bg-emerald-50 text-emerald-700",
};

function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`;
}

function fromLocalInput(v: string): string | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function formatWhen(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function isExpired(a: AdminAnnouncement): boolean {
  return a.ends_at !== null && new Date(a.ends_at).getTime() <= Date.now();
}

/** Human summary of an announcement's live visibility, computed client-side for display
 *  only — the backend is the authority on what readers actually receive. */
function windowLabel(a: AdminAnnouncement): string {
  if (!a.is_published) return "Draft — nobody can see it";
  const now = Date.now();
  const starts = a.starts_at ? new Date(a.starts_at).getTime() : null;
  const ends = a.ends_at ? new Date(a.ends_at).getTime() : null;
  if (starts && starts > now) return `Scheduled · from ${formatWhen(a.starts_at)}`;
  if (isExpired(a)) return `Expired · ended ${formatWhen(a.ends_at)} · nobody can see it`;
  if (ends) return `Live · until ${formatWhen(a.ends_at)}`;
  return "Live now";
}

export function AnnouncementsView({ token, onChanged }: AnnouncementsViewProps) {
  const [items, setItems] = useState<AdminAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const [editing, setEditing] = useState<AdminAnnouncement | null | "new">(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const rows = await adminRequest<AdminAnnouncement[]>(
        "/api/v1/admin/announcements",
        token,
      );
      setItems(rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load announcements.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  function openNew() {
    setEditing("new");
    setDraft(EMPTY_DRAFT);
    setFormError("");
  }

  function openEdit(a: AdminAnnouncement) {
    setEditing(a);
    setDraft({
      title: a.title,
      body: a.body,
      level: a.level,
      custom: customTone(a),
      audience: a.audience ?? "students", // a server not updated yet sends none
      is_published: a.is_published,
      starts_at: toLocalInput(a.starts_at),
      ends_at: toLocalInput(a.ends_at),
    });
    setFormError("");
  }

  async function save() {
    if (!draft.title.trim()) {
      setFormError("Title is required.");
      return;
    }
    if (draft.custom && !draft.custom.name.trim()) {
      setFormError("Give your tone a name.");
      return;
    }
    if (draft.custom && !HEX_COLOR.test(draft.custom.color)) {
      setFormError("The colour must be # and six digits or letters a to f, like #7c3aed.");
      return;
    }
    const starts = fromLocalInput(draft.starts_at);
    const ends = fromLocalInput(draft.ends_at);
    if (starts && ends && new Date(ends) <= new Date(starts)) {
      setFormError("End time must be after the start time.");
      return;
    }
    if (draft.is_published && ends && new Date(ends).getTime() <= Date.now()) {
      setFormError(
        "The end time has already passed, so nobody would see this. Choose a later time or clear it.",
      );
      return;
    }
    setSaving(true);
    setFormError("");
    const payload = {
      title: draft.title.trim(),
      body: draft.body,
      level: draft.level,
      tone_name: draft.custom?.name.trim() ?? null,
      tone_color: draft.custom?.color ?? null,
      audience: draft.audience,
      is_published: draft.is_published,
      starts_at: starts,
      ends_at: ends,
    };
    try {
      if (editing === "new") {
        await adminRequest("/api/v1/admin/announcements", token, {
          method: "POST",
          body: JSON.stringify(payload),
        });
      } else if (editing) {
        await adminRequest(`/api/v1/admin/announcements/${editing.id}`, token, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
      }
      setEditing(null);
      onChanged();
      load();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }

  async function togglePublish(a: AdminAnnouncement) {
    setBusyId(a.id);
    setError("");
    try {
      await adminRequest(`/api/v1/admin/announcements/${a.id}/publish`, token, {
        method: "POST",
        body: JSON.stringify({ is_published: !a.is_published }),
      });
      onChanged();
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change publish state.");
    } finally {
      setBusyId(null);
    }
  }

  async function remove(a: AdminAnnouncement) {
    if (!window.confirm(`Delete “${a.title}”? This can't be undone.`)) return;
    setBusyId(a.id);
    setError("");
    try {
      await adminRequest(`/api/v1/admin/announcements/${a.id}`, token, {
        method: "DELETE",
      });
      onChanged();
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete.");
    } finally {
      setBusyId(null);
    }
  }

  // ---- Create / edit form ----
  if (editing !== null) {
    const custom = draft.custom;
    const savedTones = usedTones(items);
    const isNewTone = custom !== null && !savedTones.some((tone) => sameTone(custom, tone));
    const setCustom = (next: CustomTone | null) => setDraft((d) => ({ ...d, custom: next }));
    // A half-typed colour keeps the picker and the preview on the last readable default.
    const shownColor = custom && HEX_COLOR.test(custom.color) ? custom.color : NEW_TONE.color;
    const who = AUDIENCES.find((x) => x.value === draft.audience)?.who;
    const pill = (selected: boolean) =>
      `inline-flex min-h-9 max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold ${
        selected ? "ring-2 ring-brand ring-offset-2" : ""
      }`;
    return (
      <div className="max-w-2xl space-y-5">
        <div className="flex items-center gap-2">
          <Megaphone className="h-4 w-4 text-brand" aria-hidden="true" />
          <h2 className="text-sm font-bold text-nav">
            {editing === "new" ? "New announcement" : "Edit announcement"}
          </h2>
        </div>

        <div className="admin-card space-y-4 rounded-2xl p-6">
          <label className="block">
            <span className="block text-sm font-semibold text-nav">Title</span>
            <input
              type="text"
              value={draft.title}
              maxLength={200}
              onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="block text-sm font-semibold text-nav">Message</span>
            <textarea
              value={draft.body}
              maxLength={8000}
              rows={4}
              onChange={(e) => setDraft((d) => ({ ...d, body: e.target.value }))}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none"
            />
          </label>

          <fieldset>
            <legend className="text-sm font-semibold text-nav">Tone</legend>
            <div className="mt-2.5 flex flex-wrap gap-3">
              {LEVELS.map((l) => (
                <button
                  key={l.value}
                  type="button"
                  aria-pressed={!custom && draft.level === l.value}
                  onClick={() => setDraft((d) => ({ ...d, level: l.value, custom: null }))}
                  className={`${pill(!custom && draft.level === l.value)} ${LEVEL_STYLE[l.value]}`}
                >
                  {l.label}
                </button>
              ))}
              {savedTones.map((tone) => {
                const selected = custom !== null && sameTone(custom, tone);
                return (
                  <button
                    key={`${tone.name}${tone.color}`}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setCustom(tone)}
                    style={{ backgroundColor: tone.color, color: inkOn(tone.color) }}
                    className={`${pill(selected)} border-slate-900/15`}
                  >
                    <span className="truncate">{tone.name}</span>
                  </button>
                );
              })}
              <button
                type="button"
                aria-pressed={isNewTone}
                onClick={() => !isNewTone && setCustom(NEW_TONE)}
                className={`${pill(isNewTone)} border-dashed border-slate-400 bg-white text-slate-700 hover:bg-slate-50`}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Make your own tone
              </button>
            </div>

            {custom && (
              <div className="mt-4 grid grid-cols-1 gap-4 rounded-xl bg-slate-50 p-4 sm:grid-cols-2">
                <label className="block">
                  <span className="block text-sm font-semibold text-nav">Tone name</span>
                  <input
                    type="text"
                    value={custom.name}
                    maxLength={40}
                    placeholder="Holiday, Exam day…"
                    onChange={(e) => setCustom({ ...custom, name: e.target.value })}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none"
                  />
                </label>
                <div>
                  <span className="block text-sm font-semibold text-nav">Colour</span>
                  <div className="mt-1.5 flex items-center gap-2">
                    <input
                      type="color"
                      aria-label="Pick a colour"
                      value={shownColor}
                      onChange={(e) => setCustom({ ...custom, color: e.target.value })}
                      className="h-10 w-14 shrink-0 cursor-pointer rounded-xl border border-slate-300 bg-white p-1"
                    />
                    <input
                      type="text"
                      aria-label="Colour code"
                      value={custom.color}
                      maxLength={7}
                      spellCheck={false}
                      onChange={(e) => setCustom({ ...custom, color: e.target.value.trim() })}
                      className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="mt-4" data-testid="tone-preview">
              <AnnouncementBanner
                tone={{ level: draft.level, tone_name: custom && (custom.name.trim() || "Your tone"), tone_color: custom && shownColor }}
                title={<span className="break-words">{draft.title.trim() || "Your title"}</span>}
                description={`${custom ? `${custom.name.trim() || "Your tone"} · ` : ""}How it will look`}
              />
            </div>
          </fieldset>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="block text-sm font-semibold text-nav">Who can see it</span>
              <select
                value={draft.audience}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, audience: e.target.value as Audience }))
                }
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand focus:outline-none"
              >
                {AUDIENCES.map((x) => (
                  <option key={x.value} value={x.value}>
                    {x.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2.5 sm:pt-7">
              <input
                type="checkbox"
                checked={draft.is_published}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, is_published: e.target.checked }))
                }
                className="h-4 w-4 rounded border-slate-300 text-brand focus:ring-brand/30"
              />
              <span className="text-sm font-medium text-slate-700">
                Published (visible to {who})
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="block text-sm font-semibold text-nav">
                Start <span className="font-normal text-slate-400">(optional)</span>
              </span>
              <input
                type="datetime-local"
                value={draft.starts_at}
                onChange={(e) => setDraft((d) => ({ ...d, starts_at: e.target.value }))}
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="block text-sm font-semibold text-nav">
                End <span className="font-normal text-slate-400">(optional)</span>
              </span>
              <input
                type="datetime-local"
                value={draft.ends_at}
                onChange={(e) => setDraft((d) => ({ ...d, ends_at: e.target.value }))}
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand focus:outline-none"
              />
            </label>
          </div>

          <p className="text-xs text-slate-500">
            Students get it under the bell at the top of the site, admins under the bell at the top
            of this console. It shows only while <strong>published</strong> and
            within the optional start/end window. Leave both blank for “show until I
            unpublish”. Times are in your local timezone.
          </p>

          {formError && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
              {formError}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setEditing(null)}
            className="cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="cursor-pointer rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? "Saving…" : editing === "new" ? "Create" : "Save changes"}
          </button>
        </div>
      </div>
    );
  }

  // ---- List ----
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-slate-500">
          {items.length} announcement{items.length === 1 ? "" : "s"} ·{" "}
          {items.filter((a) => a.is_published).length} published
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={openNew}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-brand px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-brand-strong"
          >
            <Plus className="h-3.5 w-3.5" /> New announcement
          </button>
        </div>
      </div>

      {error && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
          {error}
        </p>
      )}

      {loading && items.length === 0 ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="admin-card h-20 animate-pulse rounded-2xl" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="admin-card flex items-start gap-2.5 rounded-2xl p-5 text-sm text-slate-600">
          <Megaphone className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
          <span>No announcements yet. Create one to send students or admins a notification.</span>
        </div>
      ) : (
        <ul className="space-y-3">
          {items.map((a) => {
            const tone = customTone(a);
            return (
            <li key={a.id} className="admin-card rounded-2xl p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      style={
                        tone ? { backgroundColor: tone.color, color: inkOn(tone.color) } : undefined
                      }
                      className={`max-w-48 truncate rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                        tone ? "border-slate-900/15" : `capitalize ${LEVEL_STYLE[a.level]}`
                      }`}
                    >
                      {tone?.name ?? a.level}
                    </span>
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                      {AUDIENCES.find((x) => x.value === a.audience)?.label}
                    </span>
                    <h3 className="truncate text-sm font-bold text-nav">{a.title}</h3>
                  </div>
                  {a.body && (
                    <p className="mt-1 line-clamp-2 text-xs text-slate-600">{a.body}</p>
                  )}
                  <p
                    className={`mt-1.5 text-[11px] font-medium ${
                      !a.is_published
                        ? "text-slate-400"
                        : isExpired(a)
                          ? "text-rose-700"
                          : "text-emerald-700"
                    }`}
                  >
                    {windowLabel(a)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    disabled={busyId === a.id}
                    onClick={() => togglePublish(a)}
                    title={a.is_published ? "Unpublish" : "Publish"}
                    className="cursor-pointer rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-brand disabled:opacity-40"
                  >
                    {a.is_published ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === a.id}
                    onClick={() => openEdit(a)}
                    title="Edit"
                    className="cursor-pointer rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-brand disabled:opacity-40"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={busyId === a.id}
                    onClick={() => remove(a)}
                    title="Delete"
                    className="cursor-pointer rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-rose-600 disabled:opacity-40"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
