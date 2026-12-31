"use client";

import { useEffect, useRef, useState } from "react";
import { Check, LogOut } from "lucide-react";
import { DataSection } from "@/components/settings/DataSection";
import { DisplaySection } from "@/components/settings/DisplaySection";
import { LoginSection } from "@/components/settings/LoginSection";
import { ProfileSection } from "@/components/settings/ProfileSection";
import { StudySection } from "@/components/settings/StudySection";
import { Note, PLAIN_BUTTON } from "@/components/settings/SettingsParts";
import { fetchAccount, type AccountInfo, type StudentSettingsPatch } from "@/lib/authApi";
import { useI18n } from "@/lib/i18n";
import type { StudentPreferences } from "@/lib/preferences";

interface SettingsViewProps {
  profileName: string;
  mainLevel: string | undefined;
  dailyTarget: number;
  examDates: Record<string, string>;
  preferences: StudentPreferences;
  /** Rejects when the change could not be saved. */
  onSave: (patch: StudentSettingsPatch) => Promise<void>;
  /** The student's exam dates with one of them changed or removed. */
  examDatesWith: (exam: string, dateIso: string) => Record<string, string>;
  onSelectExam: (exam: string) => void;
  onExportBackup: () => void;
  onResetProgress: () => Promise<void>;
  onLogout: () => void;
}

type SaveState = "idle" | "saving" | "saved" | "failed";

/** Opens from the profile picture. Choices save by themselves; typed text has a Save button. */
export function SettingsView({
  profileName,
  mainLevel,
  dailyTarget,
  examDates,
  preferences,
  onSave,
  examDatesWith,
  onSelectExam,
  onExportBackup,
  onResetProgress,
  onLogout,
}: SettingsViewProps) {
  const { t, locale } = useI18n();
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [accountError, setAccountError] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const lastSaveRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    fetchAccount()
      .then((info) => {
        if (!cancelled) setAccount(info);
      })
      .catch(() => {
        if (!cancelled) setAccountError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (saveState !== "saved" && saveState !== "failed") return;
    const timer = setTimeout(() => setSaveState("idle"), saveState === "saved" ? 2500 : 7000);
    return () => clearTimeout(timer);
  }, [saveState]);

  function save(patch: StudentSettingsPatch) {
    const id = ++lastSaveRef.current;
    setSaveState("saving");
    onSave(patch)
      .then(() => {
        if (id === lastSaveRef.current) setSaveState("saved");
      })
      // Shown even when a newer change is on its way: this one was put back.
      .catch(() => setSaveState("failed"));
  }

  const joined = account
    ? new Date(account.created_at).toLocaleDateString(locale, { year: "numeric", month: "long" })
    : "";

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="m-0 text-2xl font-semibold tracking-tight text-slate-900">{t("settings.title")}</h1>

      <ProfileSection
        name={profileName}
        details={account ? `${account.email} · ${t("settings.memberSince")} ${joined}` : accountError ? "" : "…"}
        preferences={preferences}
        onSave={save}
      />
      <StudySection
        mainLevel={mainLevel}
        dailyGoal={dailyTarget}
        sessionSize={preferences.session_size}
        examDates={examDates}
        onChooseLevel={(level) => {
          onSelectExam(level);
          save({ target_exam: level });
        }}
        onChangeExamDate={(exam, date) => save({ exam_dates: examDatesWith(exam, date) })}
        onSave={save}
      />
      <DisplaySection preferences={preferences} onSave={save} />
      {accountError ? (
        <Note kind="bad">{t("settings.login.failed")}</Note>
      ) : (
        <LoginSection account={account} onAccountChange={setAccount} />
      )}
      <DataSection onExport={onExportBackup} onReset={onResetProgress} />

      <button type="button" onClick={onLogout} className={`${PLAIN_BUTTON} gap-2 self-start`}>
        <LogOut className="h-4 w-4" aria-hidden="true" />
        {t("action.logout")}
      </button>

      {/* Stays in view while scrolling, above the phone's bottom bar. */}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 flex justify-center lg:bottom-6"
      >
        {saveState !== "idle" && (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold text-white shadow-lg ${
              saveState === "failed" ? "bg-rose-600" : "bg-slate-800"
            }`}
          >
            {saveState === "saved" && <Check className="h-4 w-4" aria-hidden="true" />}
            {t(`settings.${saveState}`)}
          </span>
        )}
      </div>
    </div>
  );
}
