"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Avatar, AVATAR_COLORS, AVATAR_ICONS } from "@/components/ui/Avatar";
import { INPUT_CLASS, PRIMARY_BUTTON, Setting, SettingsSection } from "@/components/settings/SettingsParts";
import type { StudentSettingsPatch } from "@/lib/authApi";
import { useI18n } from "@/lib/i18n";
import type { AvatarColor, AvatarIcon, StudentPreferences } from "@/lib/preferences";

interface ProfileSectionProps {
  name: string;
  /** Email and join date, shown under the name. */
  details: string;
  preferences: StudentPreferences;
  onSave: (patch: StudentSettingsPatch) => void;
}

const ICONS = ["", ...Object.keys(AVATAR_ICONS)] as AvatarIcon[];
const COLORS = Object.keys(AVATAR_COLORS) as AvatarColor[];

export function ProfileSection({ name, details, preferences, onSave }: ProfileSectionProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(name);
  useEffect(() => setDraft(name), [name]);
  const clean = draft.trim();

  function submit(e: FormEvent) {
    e.preventDefault();
    if (clean && clean !== name) onSave({ display_name: clean });
  }

  const ring = (active: boolean) =>
    `cursor-pointer rounded-full p-1 ring-2 transition-shadow ${
      active ? "ring-brand" : "ring-transparent hover:ring-slate-300"
    }`;

  return (
    <SettingsSection title={t("settings.profile")}>
      <div className="flex items-center gap-4 py-4">
        <Avatar
          name={name}
          color={preferences.avatar_color}
          icon={preferences.avatar_icon}
          className="h-16 w-16 text-3xl"
        />
        <div className="min-w-0">
          <p className="m-0 truncate text-lg font-semibold text-slate-900">{name}</p>
          <p className="m-0 mt-0.5 break-words text-[13px] text-slate-600">{details}</p>
        </div>
      </div>

      <Setting label={t("settings.name")}>
        <form onSubmit={submit} className="flex gap-2">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={80}
            autoComplete="name"
            aria-label={t("settings.name")}
            className={`${INPUT_CLASS} min-w-0 flex-1 sm:max-w-sm`}
          />
          <button type="submit" disabled={!clean || clean === name} className={PRIMARY_BUTTON}>
            {t("common.save")}
          </button>
        </form>
      </Setting>

      <Setting label={t("settings.picture")}>
        <div role="group" aria-label={t("settings.picture")} className="-ml-1 flex flex-wrap gap-1.5">
          {ICONS.map((icon) => {
            const active = preferences.avatar_icon === icon;
            const label = icon ? t(`settings.icon.${icon}`) : t("settings.letter");
            return (
              <button
                key={icon}
                type="button"
                aria-pressed={active}
                aria-label={label}
                title={label}
                onClick={() => {
                  if (!active) onSave({ preferences: { avatar_icon: icon } });
                }}
                className={ring(active)}
              >
                <Avatar name={name} color={preferences.avatar_color} icon={icon} className="h-10 w-10 text-xl" />
              </button>
            );
          })}
        </div>
        <div role="group" aria-label={t("settings.color")} className="-ml-1 mt-3 flex flex-wrap gap-1.5">
          {COLORS.map((color) => {
            const active = preferences.avatar_color === color;
            const label = t(`settings.color.${color}`);
            return (
              <button
                key={color}
                type="button"
                aria-pressed={active}
                aria-label={label}
                title={label}
                onClick={() => {
                  if (!active) onSave({ preferences: { avatar_color: color } });
                }}
                className={ring(active)}
              >
                <span className={`block h-9 w-9 rounded-full ${AVATAR_COLORS[color]}`} />
              </button>
            );
          })}
        </div>
      </Setting>
    </SettingsSection>
  );
}
