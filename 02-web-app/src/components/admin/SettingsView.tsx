"use client";

import { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import type { PlatformSettings } from "@/components/admin/types";

interface SettingsViewProps {
  token: string;
}

const LANGUAGES: { code: string; label: string }[] = [
  { code: "en", label: "English" },
  { code: "ja", label: "日本語" },
  { code: "ne", label: "नेपाली" },
];

interface ToggleRowProps {
  label: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}

function ToggleRow({ label, description, checked, onChange }: ToggleRowProps) {
  return (
    <label className="flex items-start justify-between gap-4 py-3.5">
      <span>
        <span className="block text-sm font-semibold text-white">{label}</span>
        <span className="mt-0.5 block text-xs text-white/55">{description}</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors ${
          checked ? "bg-gradient-to-r from-indigo-500 to-violet-500" : "bg-white/15"
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${
            checked ? "left-[22px]" : "left-0.5"
          }`}
        />
      </button>
    </label>
  );
}

export function SettingsView({ token }: SettingsViewProps) {
  const [form, setForm] = useState<PlatformSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    adminRequest<PlatformSettings>("/api/v1/admin/settings", token)
      .then((s) => {
        if (!cancelled) setForm(s);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load settings.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  function patch(changes: Partial<PlatformSettings>) {
    setForm((prev) => (prev ? { ...prev, ...changes } : prev));
    setSuccess("");
  }

  async function handleSave() {
    if (!form) return;
    if (!form.site_name.trim()) {
      setError("Website name cannot be blank.");
      return;
    }
    if (
      form.maintenance_mode &&
      !window.confirm(
        "Enable maintenance mode? Students will be blocked from the platform until it is turned off.",
      )
    ) {
      return;
    }
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const updated = await adminRequest<PlatformSettings>(
        "/api/v1/admin/settings",
        token,
        {
          method: "PUT",
          body: JSON.stringify({
            site_name: form.site_name,
            registration_enabled: form.registration_enabled,
            guest_access_enabled: form.guest_access_enabled,
            maintenance_mode: form.maintenance_mode,
            default_language: form.default_language,
          }),
        },
      );
      setForm(updated);
      setSuccess("Settings saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save settings.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="glass-card h-64 animate-pulse rounded-2xl" />;
  }

  if (error && !form) {
    return (
      <p className="rounded-xl border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-sm font-medium text-rose-200">
        {error}
      </p>
    );
  }

  if (!form) return null;

  return (
    <div className="max-w-2xl space-y-5">
      <div className="glass-card rounded-2xl p-6">
        <h2 className="text-sm font-bold text-white">General</h2>
        <div className="mt-4 space-y-4">
          <label className="block">
            <span className="block text-sm font-semibold text-white">Website name</span>
            <input
              type="text"
              value={form.site_name}
              maxLength={100}
              onChange={(e) => patch({ site_name: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white focus:border-indigo-400 focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="block text-sm font-semibold text-white">Default language</span>
            <select
              value={form.default_language}
              onChange={(e) => patch({ default_language: e.target.value })}
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white focus:border-indigo-400 focus:outline-none"
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-white/45">
              Interface language availability — not a claim that all content is translated.
            </span>
          </label>
        </div>
      </div>

      <div className="glass-card rounded-2xl p-6">
        <h2 className="text-sm font-bold text-white">Access</h2>
        <div className="mt-2 divide-y divide-white/10">
          <ToggleRow
            label="Student registration"
            description="Allow new accounts to be created. Enforced by the backend, not just the UI."
            checked={form.registration_enabled}
            onChange={(v) => patch({ registration_enabled: v })}
          />
          <ToggleRow
            label="Guest access"
            description="Allow visitors to browse and practice without an account."
            checked={form.guest_access_enabled}
            onChange={(v) => patch({ guest_access_enabled: v })}
          />
          <ToggleRow
            label="Maintenance mode"
            description="Temporarily block the platform for students while you work on it."
            checked={form.maintenance_mode}
            onChange={(v) => patch({ maintenance_mode: v })}
          />
        </div>
      </div>

      {error && (
        <p className="rounded-xl border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-sm font-medium text-rose-200">
          {error}
        </p>
      )}
      {success && (
        <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-2 text-sm font-medium text-emerald-300">
          {success}
        </p>
      )}

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-white/45">
          {form.updated_by
            ? `Last updated by ${form.updated_by}`
            : "Not yet modified"}
        </p>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>
    </div>
  );
}
