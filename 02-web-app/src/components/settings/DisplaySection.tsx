"use client";

import { Choices, Setting, SettingsSection, Switch } from "@/components/settings/SettingsParts";
import { FuriganaText } from "@/components/ui/FuriganaText";
import type { StudentSettingsPatch } from "@/lib/authApi";
import { LOCALES, useI18n } from "@/lib/i18n";
import { TEXT_SIZES, type StudentPreferences } from "@/lib/preferences";
import { usePublicConfig } from "@/lib/usePublicConfig";

interface DisplaySectionProps {
  preferences: StudentPreferences;
  onSave: (patch: StudentSettingsPatch) => void;
}

const EXAMPLE = "毎朝、駅まで歩いて行きます。";
const EXAMPLE_MARKED = "{毎朝|まいあさ}、{駅|えき}まで{歩|ある}いて{行|い}きます。";

export function DisplaySection({ preferences, onSave }: DisplaySectionProps) {
  const { t, locale, setLocale } = useI18n();
  const config = usePublicConfig();
  // The same languages as the header menu.
  const locales = LOCALES.filter((l) => config.languages.includes(l.code) || l.code === locale);

  return (
    <SettingsSection title={t("settings.display")}>
      <Setting label={t("nav.language")}>
        {/* setLocale also saves the choice to the account (see I18nProvider in QuizApp). */}
        <Choices
          label={t("nav.language")}
          options={locales.map((l) => ({ value: l.code, label: l.label }))}
          value={locale}
          onChange={setLocale}
        />
      </Setting>

      <Setting
        label={t("settings.furigana")}
        hint={t("settings.furigana.hint")}
        side={
          <Switch
            label={t("settings.furigana")}
            checked={preferences.furigana}
            onChange={(furigana) => onSave({ preferences: { furigana } })}
          />
        }
      />

      <Setting label={t("settings.textSize")}>
        <Choices
          label={t("settings.textSize")}
          options={TEXT_SIZES.map((size) => ({ value: size, label: t(`settings.textSize.${size}`) }))}
          value={preferences.text_size}
          onChange={(text_size) => onSave({ preferences: { text_size } })}
        />
        <div className="mt-3 rounded-xl bg-slate-50 px-4 py-3">
          <p className="m-0 text-xs font-medium text-slate-600">{t("settings.preview")}</p>
          <p lang="ja" className="jp-text m-0 text-lg font-medium text-slate-900">
            <FuriganaText text={EXAMPLE} marked={EXAMPLE_MARKED} />
          </p>
        </div>
      </Setting>
    </SettingsSection>
  );
}
