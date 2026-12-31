"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { INPUT_CLASS, Note, PLAIN_BUTTON, PRIMARY_BUTTON, Setting, SettingsSection } from "@/components/settings/SettingsParts";
import {
  ApiError,
  changeEmailApi,
  changePasswordApi,
  signOutOtherDevicesApi,
  type AccountInfo,
} from "@/lib/authApi";
import { useI18n, type TranslationKey } from "@/lib/i18n";

interface LoginSectionProps {
  /** Null while it loads. */
  account: AccountInfo | null;
  onAccountChange: (account: AccountInfo) => void;
}

type OpenForm = "email" | "password" | null;

const REFUSALS: Record<number, TranslationKey> = {
  400: "settings.error.wrong",
  409: "settings.error.taken",
  429: "settings.error.tooMany",
};

export function LoginSection({ account, onAccountChange }: LoginSectionProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState<OpenForm>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ where: OpenForm | "devices"; text: string } | null>(null);

  function toggle(form: OpenForm) {
    setOpen((now) => (now === form ? null : form));
    setError("");
    setDone(null);
  }

  async function run(where: OpenForm | "devices", action: () => Promise<void>, success: TranslationKey) {
    setBusy(true);
    setError("");
    setDone(null);
    try {
      await action();
      setOpen(null);
      setDone({ where, text: t(success) });
    } catch (err) {
      const known = err instanceof ApiError ? REFUSALS[err.status] : undefined;
      setError(known ? t(known) : err instanceof Error ? err.message : t("settings.failed"));
    } finally {
      setBusy(false);
    }
  }

  function submitEmail(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email")).trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      setError(t("settings.error.email"));
      return;
    }
    void run(
      "email",
      async () =>
        onAccountChange(
          await changeEmailApi({ new_email: email, current_password: String(form.get("current")) })
        ),
      "settings.emailChanged"
    );
  }

  function submitPassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const current = String(form.get("current"));
    const next = String(form.get("next"));
    const problem: TranslationKey | null =
      next.length < 8
        ? "settings.error.short"
        : next !== form.get("repeat")
          ? "settings.error.repeat"
          : next === current
            ? "settings.error.same"
            : null;
    if (problem) {
      setError(t(problem));
      return;
    }
    void run(
      "password",
      async () => {
        await changePasswordApi({ current_password: current, new_password: next });
        if (account) onAccountChange({ ...account, other_devices: 0 });
      },
      "settings.passwordChanged"
    );
  }

  const changeButton = (form: OpenForm, label: string) => (
    <button
      type="button"
      onClick={() => toggle(form)}
      disabled={busy || !account}
      aria-expanded={open === form}
      aria-label={`${open === form ? t("common.cancel") : t("settings.change")}: ${label}`}
      className={PLAIN_BUTTON}
    >
      {open === form ? t("common.cancel") : t("settings.change")}
    </button>
  );

  const submitRow = (
    <>
      {error && <Note kind="bad">{error}</Note>}
      <button type="submit" disabled={busy} className={PRIMARY_BUTTON}>
        {busy ? t("settings.saving") : t("common.save")}
      </button>
    </>
  );

  const devices = account?.other_devices ?? 0;

  return (
    <SettingsSection title={t("settings.login")}>
      <Setting
        label={t("settings.email")}
        hint={account?.email ?? "…"}
        side={changeButton("email", t("settings.email"))}
      >
        {open === "email" ? (
          <form onSubmit={submitEmail} noValidate className="flex max-w-sm flex-col gap-3">
            <Field label={t("settings.newEmail")}>
              <input name="email" type="email" autoComplete="email" maxLength={255} className={INPUT_CLASS} />
            </Field>
            <PasswordField name="current" label={t("settings.currentPassword")} autoComplete="current-password" />
            {submitRow}
          </form>
        ) : (
          done?.where === "email" && <Note kind="good">{done.text}</Note>
        )}
      </Setting>

      <Setting
        label={t("settings.password")}
        hint={open === "password" ? t("settings.password.hint") : "••••••••"}
        side={changeButton("password", t("settings.password"))}
      >
        {open === "password" ? (
          <form onSubmit={submitPassword} noValidate className="flex max-w-sm flex-col gap-3">
            {/* Tells password managers which login to update. */}
            <input type="email" autoComplete="username" value={account?.email ?? ""} readOnly hidden />
            <PasswordField name="current" label={t("settings.currentPassword")} autoComplete="current-password" />
            <PasswordField name="next" label={t("settings.newPassword")} autoComplete="new-password" />
            <PasswordField name="repeat" label={t("settings.repeatPassword")} autoComplete="new-password" />
            {submitRow}
          </form>
        ) : (
          done?.where === "password" && <Note kind="good">{done.text}</Note>
        )}
      </Setting>

      <Setting
        label={t("settings.devices")}
        hint={
          !account
            ? "…"
            : devices > 0
              ? `${t("settings.devices.some")} ${devices}`
              : t("settings.devices.none")
        }
        side={
          devices > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setOpen(null);
                void run(
                  "devices",
                  async () => {
                    await signOutOtherDevicesApi();
                    if (account) onAccountChange({ ...account, other_devices: 0 });
                  },
                  "settings.devices.done"
                );
              }}
              className={PLAIN_BUTTON}
            >
              {t("settings.devices.signOut")}
            </button>
          )
        }
      >
        {done?.where === "devices" ? (
          <Note kind="good">{done.text}</Note>
        ) : (
          error && !open && <Note kind="bad">{error}</Note>
        )}
      </Setting>
    </SettingsSection>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[13px] font-medium text-slate-700">{label}</span>
      {children}
    </label>
  );
}

function PasswordField({ name, label, autoComplete }: { name: string; label: string; autoComplete: string }) {
  return (
    <Field label={label}>
      <input name={name} type="password" autoComplete={autoComplete} maxLength={128} className={INPUT_CLASS} />
    </Field>
  );
}
