"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Save } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import { useAdminData } from "@/components/admin/useAdminData";
import type { PlatformSettings, TutorUsage } from "@/components/admin/types";
import type { PublicConfig } from "@/lib/contentApi";
import {
  NUMBER_FIELDS,
  settingsChanges,
  toDraft,
  type NumberField,
  type SettingsDraft,
} from "@/lib/settingsForm";

interface SettingsViewProps {
  token: string;
}

const LANGUAGES: { code: string; label: string }[] = [
  { code: "en", label: "English" },
  { code: "ja", label: "日本語" },
  { code: "ne", label: "नेपाली" },
];

const FIELD =
  "mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="admin-card rounded-2xl p-5 sm:p-6">
      <h2 className="text-sm font-bold text-nav">{title}</h2>
      <div className="mt-4 space-y-5">{children}</div>
    </section>
  );
}

function Field({ label, help, children }: { label: string; help: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="block text-sm font-semibold text-nav">{label}</span>
      {children}
      <span className="mt-1 block text-xs text-slate-500">{help}</span>
    </label>
  );
}

interface ToggleRowProps {
  label: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}

function ToggleRow({ label, description, checked, onChange }: ToggleRowProps) {
  return (
    <label className="flex items-start justify-between gap-4">
      <span>
        <span className="block text-sm font-semibold text-nav">{label}</span>
        <span className="mt-0.5 block text-xs text-slate-500">{description}</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors ${
          checked ? "bg-brand" : "bg-slate-300"
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-xs transition-all ${
            checked ? "left-[22px]" : "left-0.5"
          }`}
        />
      </button>
    </label>
  );
}

/** This month's Ask Manabi AI money, against the saved limit. */
function AiUsage({ usage, budget }: { usage: TutorUsage; budget: number }) {
  const share = budget > 0 ? Math.min(100, (usage.spent_usd / budget) * 100) : 100;
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      <p className="text-sm text-slate-700">
        <strong className="text-slate-900">${usage.spent_usd.toFixed(2)}</strong> of $
        {budget.toFixed(2)} counted this month
      </p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
        <div
          className={`h-2 rounded-full ${share >= 80 ? "bg-amber-500" : "bg-brand"}`}
          style={{ width: `${share}%` }}
        />
      </div>
      <p className="mt-2 text-xs text-slate-500">
        {usage.answered} new explanations written, {usage.failed} failed. {usage.saved} are saved
        and shown again for free. The money is an estimate from Google&apos;s price list; while
        your key is on the free plan, Google charges nothing.
      </p>
    </div>
  );
}

export function SettingsView({ token }: SettingsViewProps) {
  const { data, error: loadError, reload } = useAdminData<PlatformSettings>(
    "/api/v1/admin/settings",
    token,
  );
  const usage = useAdminData<TutorUsage>("/api/v1/admin/tutor-usage", token);
  // Languages turned off in Language Settings cannot be the default.
  const website = useAdminData<PublicConfig>("/api/v1/content/config", token);
  const [saved, setSaved] = useState<PlatformSettings | null>(null);
  const [draft, setDraft] = useState<SettingsDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (!data) return;
    setSaved(data);
    setDraft(toDraft(data));
  }, [data]);

  if (!saved || !draft) {
    return loadError ? (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
        {loadError}{" "}
        <button type="button" onClick={reload} className="cursor-pointer font-semibold underline">
          Try again
        </button>
      </div>
    ) : (
      <div className="admin-card h-64 animate-pulse rounded-2xl" />
    );
  }

  const { changes, error: invalid } = settingsChanges(saved, draft);
  const changed = Object.keys(changes).length > 0 || invalid !== "";

  function patch(part: Partial<SettingsDraft>) {
    setDraft((prev) => (prev ? { ...prev, ...part } : prev));
    setSuccess(false);
    setError("");
  }

  async function handleSave() {
    if (invalid) {
      setError(invalid);
      return;
    }
    if (
      changes.maintenance_mode &&
      !window.confirm(
        "Turn on maintenance mode? Students cannot practise or start a mock until you turn it off. A mock already running can be finished.",
      )
    ) {
      return;
    }
    setSaving(true);
    setError("");
    setSuccess(false);
    try {
      const updated = await adminRequest<PlatformSettings>("/api/v1/admin/settings", token, {
        method: "PUT",
        body: JSON.stringify(changes),
      });
      setSaved(updated);
      setDraft(toDraft(updated));
      setSuccess(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save settings.");
    } finally {
      setSaving(false);
    }
  }

  const numberInput = (key: NumberField) => (
    <input
      type="number"
      inputMode={NUMBER_FIELDS[key].whole ? "numeric" : "decimal"}
      min={NUMBER_FIELDS[key].min}
      max={NUMBER_FIELDS[key].max}
      step={NUMBER_FIELDS[key].whole ? 1 : "any"}
      value={draft[key]}
      onChange={(e) => patch({ [key]: e.target.value })}
      className={`${FIELD} sm:max-w-40`}
    />
  );

  return (
    <div className="max-w-2xl space-y-5">
      <Section title="Website">
        <Field label="Website name" help="Shown at the top of the student website and in the sign-in window.">
          <input
            type="text"
            value={draft.site_name}
            maxLength={100}
            onChange={(e) => patch({ site_name: e.target.value })}
            className={FIELD}
          />
        </Field>
        <Field
          label="Help contact for students"
          help="An email, an https link or a LINE id. Students see it in the sign-in window (for example when they forgot their password) and at the bottom of Home. Everyone who opens the website can read it. Leave it empty to show nothing."
        >
          <input
            type="text"
            value={draft.support_contact}
            maxLength={200}
            placeholder="help@example.com"
            onChange={(e) => patch({ support_contact: e.target.value })}
            className={FIELD}
          />
        </Field>
        <Field
          label="Default language"
          help="For visitors who have not picked a language yet. Only menus and buttons are translated."
        >
          <select
            value={draft.default_language}
            onChange={(e) => patch({ default_language: e.target.value })}
            className={FIELD}
          >
            {LANGUAGES.map((l) => (
              <option
                key={l.code}
                value={l.code}
                disabled={website.data !== null && !website.data.languages.includes(l.code)}
              >
                {l.label}
              </option>
            ))}
          </select>
        </Field>
      </Section>

      <Section title="New students">
        <ToggleRow
          label="Student registration"
          description="Allow new accounts to be created."
          checked={draft.registration_enabled}
          onChange={(v) => patch({ registration_enabled: v })}
        />
        <Field
          label="Student places"
          help="Sign-ups close by themselves when this many students have an account. 0 means no limit."
        >
          {numberInput("max_students")}
        </Field>
        <Field
          label="Daily goal"
          help="Questions a day a new student starts with. Students can change their own; accounts that exist already keep theirs."
        >
          {numberInput("default_daily_target")}
        </Field>
      </Section>

      <Section title="Access">
        <ToggleRow
          label="Guest access"
          description="Allow visitors to browse and practise without an account."
          checked={draft.guest_access_enabled}
          onChange={(v) => patch({ guest_access_enabled: v })}
        />
        <ToggleRow
          label="Maintenance mode"
          description="Close practice and new mocks for students while you work on the website."
          checked={draft.maintenance_mode}
          onChange={(v) => patch({ maintenance_mode: v })}
        />
        <Field
          label="Maintenance message"
          help="What students read while maintenance mode is on. Say when you will be back."
        >
          <textarea
            rows={2}
            value={draft.maintenance_message}
            maxLength={300}
            placeholder="The platform is temporarily down for maintenance. Please check back soon."
            onChange={(e) => patch({ maintenance_message: e.target.value })}
            className={FIELD}
          />
        </Field>
      </Section>

      <Section title="Ask Manabi AI">
        {usage.data && <AiUsage usage={usage.data} budget={saved.tutor_monthly_budget_usd} />}
        {usage.error && <p className="text-xs text-rose-700">{usage.error}</p>}
        <Field
          label="New explanations per student a day"
          help="Saved explanations are free and do not count. 0 stops new ones for everybody."
        >
          {numberInput("tutor_daily_limit")}
        </Field>
        <Field
          label="Money limit per month (US dollars)"
          help="For all students together. At the limit, no new explanations are written until next month."
        >
          {numberInput("tutor_monthly_budget_usd")}
        </Field>
      </Section>

      <div className="sticky bottom-0 z-10 space-y-2 border-t border-slate-200 bg-[#f6f7f9] py-3">
        {error && (
          <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || !changed}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Save className="h-4 w-4" /> {saving ? "Saving…" : "Save settings"}
          </button>
          <span role="status" className="text-xs text-slate-600">
            {success
              ? "Saved. Students see it the next time they open the website."
              : changed
                ? "You have changes that are not saved."
                : saved.updated_by
                  ? `Last changed by ${saved.updated_by}`
                  : ""}
          </span>
        </div>
      </div>
    </div>
  );
}
