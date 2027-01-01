"use client";

import { useState } from "react";
import { Note, PLAIN_BUTTON, Setting, SettingsSection } from "@/components/settings/SettingsParts";
import { useI18n } from "@/lib/i18n";

interface DataSectionProps {
  onExport: () => void;
  onReset: () => Promise<void>;
}

const RED_BUTTON =
  "inline-flex h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50";

export function DataSection({ onExport, onReset }: DataSectionProps) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<"done" | "failed" | null>(null);

  async function reset() {
    setBusy(true);
    try {
      await onReset();
      setResult("done");
      setAsking(false);
    } catch {
      setResult("failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsSection title={t("settings.data")}>
      <Setting
        label={t("action.export")}
        hint={t("settings.export.hint")}
        side={
          <button type="button" onClick={onExport} className={PLAIN_BUTTON}>
            {t("common.export")}
          </button>
        }
      />
      <Setting
        label={t("settings.reset")}
        hint={t("settings.reset.hint")}
        side={
          !asking && (
            <button
              type="button"
              onClick={() => {
                setAsking(true);
                setResult(null);
              }}
              className={`${PLAIN_BUTTON} text-rose-700`}
            >
              {t("settings.reset")}
            </button>
          )
        }
      >
        {asking && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
            <p className="m-0 text-sm text-rose-900">{t("settings.reset.warning")}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => setAsking(false)} disabled={busy} className={PLAIN_BUTTON}>
                {t("common.cancel")}
              </button>
              <button type="button" onClick={() => void reset()} disabled={busy} className={RED_BUTTON}>
                {t("settings.reset.confirm")}
              </button>
            </div>
          </div>
        )}
        {result && (
          <div className={asking ? "mt-3" : ""}>
            <Note kind={result === "done" ? "good" : "bad"}>
              {t(result === "done" ? "settings.reset.done" : "settings.failed")}
            </Note>
          </div>
        )}
      </Setting>
    </SettingsSection>
  );
}
