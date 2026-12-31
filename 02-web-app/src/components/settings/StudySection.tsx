"use client";

import { useEffect, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { Choices, INPUT_CLASS, Note, PRIMARY_BUTTON, Setting, SettingsSection } from "@/components/settings/SettingsParts";
import type { StudentSettingsPatch } from "@/lib/authApi";
import { useI18n } from "@/lib/i18n";
import { LEVEL_TABS } from "@/lib/levels";
import { DAILY_GOAL, isFinishedDate, parseDailyGoal, SESSION_SIZES } from "@/lib/preferences";

interface StudySectionProps {
  mainLevel: string | undefined;
  dailyGoal: number;
  sessionSize: number;
  examDates: Record<string, string>;
  onChooseLevel: (level: string) => void;
  onChangeExamDate: (exam: string, dateIso: string) => void;
  onSave: (patch: StudentSettingsPatch) => void;
}

const LEVELS = LEVEL_TABS.filter((level) => level.id !== "ALL");
const DAILY_GOALS = [10, 20, 30, 50];

export function StudySection({
  mainLevel,
  dailyGoal,
  sessionSize,
  examDates,
  onChooseLevel,
  onChangeExamDate,
  onSave,
}: StudySectionProps) {
  const { t } = useI18n();
  const isPreset = DAILY_GOALS.includes(dailyGoal);
  const [otherGoal, setOtherGoal] = useState("");
  const [goalError, setGoalError] = useState(false);
  useEffect(() => setOtherGoal(isPreset ? "" : String(dailyGoal)), [dailyGoal, isPreset]);

  function submitGoal(e: FormEvent) {
    e.preventDefault();
    const goal = parseDailyGoal(otherGoal);
    setGoalError(goal === null);
    if (goal !== null && goal !== dailyGoal) onSave({ daily_target: goal });
  }

  return (
    <SettingsSection title={t("settings.study")}>
      <Setting label={t("settings.mainLevel")} hint={t("settings.mainLevel.hint")}>
        <Choices
          label={t("settings.mainLevel")}
          options={LEVELS.map((level) => ({ value: level.id, label: level.label }))}
          value={mainLevel}
          onChange={onChooseLevel}
        />
      </Setting>

      <Setting label={t("settings.dailyGoal")}>
        <div className="flex flex-wrap items-center gap-2">
          <Choices
            label={t("settings.dailyGoal")}
            options={DAILY_GOALS.map((n) => ({ value: n, label: String(n) }))}
            value={dailyGoal}
            onChange={(n) => {
              setGoalError(false);
              onSave({ daily_target: n });
            }}
          />
          <form onSubmit={submitGoal} noValidate className="flex items-center gap-2">
            <input
              type="number"
              inputMode="numeric"
              min={DAILY_GOAL.min}
              max={DAILY_GOAL.max}
              value={otherGoal}
              onChange={(e) => {
                setOtherGoal(e.target.value);
                setGoalError(false);
              }}
              placeholder={t("settings.dailyGoal.other")}
              aria-label={t("settings.dailyGoal.other")}
              aria-invalid={goalError}
              className={`${INPUT_CLASS} max-w-36`}
            />
            <button
              type="submit"
              disabled={!otherGoal || otherGoal === String(dailyGoal)}
              className={PRIMARY_BUTTON}
            >
              {t("common.save")}
            </button>
          </form>
        </div>
        {goalError && (
          <div className="mt-2">
            <Note kind="bad">{t("settings.dailyGoal.range")}</Note>
          </div>
        )}
      </Setting>

      <Setting label={t("settings.sessionSize")}>
        <Choices
          label={t("settings.sessionSize")}
          options={SESSION_SIZES.map((n) => ({ value: n, label: String(n) }))}
          value={sessionSize}
          onChange={(n) => onSave({ preferences: { session_size: n } })}
        />
      </Setting>

      <Setting label={t("settings.examDates")} hint={t("settings.examDates.hint")}>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {LEVELS.map((level) => (
            <ExamDateField
              key={level.id}
              label={level.label}
              saved={examDates[level.id] ?? ""}
              onChange={(date) => onChangeExamDate(level.id, date)}
            />
          ))}
        </div>
      </Setting>
    </SettingsSection>
  );
}

interface ExamDateFieldProps {
  label: string;
  saved: string;
  onChange: (dateIso: string) => void;
}

function ExamDateField({ label, saved, onChange }: ExamDateFieldProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(saved);
  useEffect(() => setDraft(saved), [saved]);

  return (
    <div className="flex items-center gap-2">
      <span className="w-20 shrink-0 text-sm font-medium text-slate-700">{label}</span>
      <input
        type="date"
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          if (isFinishedDate(e.target.value) && e.target.value !== saved) onChange(e.target.value);
        }}
        // An empty or half-typed date is never saved; the button beside it removes the date.
        onBlur={() => setDraft(saved)}
        aria-label={`${t("settings.examDates")}: ${label}`}
        className={`${INPUT_CLASS} min-w-0 flex-1`}
      />
      <button
        type="button"
        onClick={() => onChange("")}
        disabled={!saved}
        aria-label={`${t("settings.clearDate")}: ${label}`}
        title={t("settings.clearDate")}
        className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 disabled:invisible"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
