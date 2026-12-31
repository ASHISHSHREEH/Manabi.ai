import type { PlatformSettings } from "../components/admin/types.ts";

/** Number boxes keep what was typed, so an empty box is not silently a zero. */
export const NUMBER_FIELDS = {
  default_daily_target: { label: "Daily goal", min: 5, max: 200, whole: true },
  max_students: { label: "Student places", min: 0, max: 100_000, whole: true },
  tutor_daily_limit: { label: "New explanations per student a day", min: 0, max: 200, whole: true },
  tutor_monthly_budget_usd: { label: "Money limit per month", min: 0, max: 1000, whole: false },
} as const;

export type NumberField = keyof typeof NUMBER_FIELDS;
const TEXT_FIELDS = ["site_name", "support_contact", "maintenance_message"] as const;
const OTHER_FIELDS = [
  "default_language",
  "registration_enabled",
  "guest_access_enabled",
  "maintenance_mode",
] as const;

export type SettingsDraft = Omit<PlatformSettings, NumberField | "updated_at" | "updated_by"> &
  Record<NumberField, string>;

export function toDraft(s: PlatformSettings): SettingsDraft {
  const { updated_at: _at, updated_by: _by, ...rest } = s;
  return {
    ...rest,
    default_daily_target: String(s.default_daily_target),
    max_students: String(s.max_students),
    tutor_daily_limit: String(s.tutor_daily_limit),
    tutor_monthly_budget_usd: String(s.tutor_monthly_budget_usd),
  };
}

/** Only what differs from the saved settings, so two admins saving different things do not
 *  undo each other. `error` is the first thing that cannot be saved. */
export function settingsChanges(
  saved: PlatformSettings,
  draft: SettingsDraft,
): { changes: Partial<PlatformSettings>; error: string } {
  const changes: Record<string, unknown> = {};
  let error = "";
  for (const key of TEXT_FIELDS) {
    const value = draft[key].trim();
    if (value !== saved[key]) changes[key] = value;
  }
  if (changes.site_name === "") error = "Website name cannot be blank.";
  for (const key of OTHER_FIELDS) {
    if (draft[key] !== saved[key]) changes[key] = draft[key];
  }
  for (const key of Object.keys(NUMBER_FIELDS) as NumberField[]) {
    const { label, min, max, whole } = NUMBER_FIELDS[key];
    const text = draft[key].trim();
    const value = Number(text);
    if (text === "" || Number.isNaN(value) || value < min || value > max || (whole && !Number.isInteger(value))) {
      error ||= `${label}: use a ${whole ? "whole number" : "number"} from ${min} to ${max}.`;
    } else if (value !== saved[key]) {
      changes[key] = value;
    }
  }
  return { changes: changes as Partial<PlatformSettings>, error };
}
