"use client";

import { useId, type ReactNode } from "react";

export const INPUT_CLASS =
  "h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-brand focus:outline-none";
export const PRIMARY_BUTTON =
  "inline-flex h-11 cursor-pointer items-center justify-center rounded-xl bg-brand px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-50";
export const PLAIN_BUTTON =
  "inline-flex h-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

export function SettingsSection({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="rounded-2xl border border-slate-200 bg-white px-4 shadow-xs md:px-5"
    >
      <h2 id={id} className="m-0 pt-4 text-[17px] font-semibold text-slate-900">
        {title}
      </h2>
      <div className="divide-y divide-slate-100">{children}</div>
    </section>
  );
}

interface SettingProps {
  label: string;
  hint?: string;
  /** Small control kept on the same line as the label. */
  side?: ReactNode;
  children?: ReactNode;
}

export function Setting({ label, hint, side, children }: SettingProps) {
  return (
    <div className="py-4">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="m-0 text-sm font-semibold text-slate-800">{label}</p>
          {hint && <p className="m-0 mt-0.5 break-words text-[13px] text-slate-600">{hint}</p>}
        </div>
        {side}
      </div>
      {children && <div className="mt-3">{children}</div>}
    </div>
  );
}

interface ChoicesProps<T extends string | number> {
  label: string;
  options: { value: T; label: string }[];
  value: T | undefined;
  onChange: (value: T) => void;
}

/** A row of buttons where one is chosen. */
export function Choices<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: ChoicesProps<T>) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => {
              if (!active) onChange(option.value);
            }}
            className={`h-11 min-w-14 cursor-pointer rounded-xl border px-3.5 text-sm font-semibold transition-colors ${
              active
                ? "border-brand bg-brand text-white"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

interface SwitchProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function Switch({ label, checked, onChange }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="flex h-11 w-14 shrink-0 cursor-pointer items-center justify-center"
    >
      <span
        className={`flex h-7 w-12 items-center rounded-full p-0.5 transition-colors ${
          checked ? "bg-brand" : "bg-slate-400"
        }`}
      >
        <span
          className={`h-6 w-6 rounded-full bg-white shadow-sm transition-transform ${
            checked ? "translate-x-5" : ""
          }`}
        />
      </span>
    </button>
  );
}

export function Note({ kind, children }: { kind: "good" | "bad"; children: ReactNode }) {
  return (
    <p
      role={kind === "bad" ? "alert" : "status"}
      className={`m-0 rounded-xl border px-3 py-2 text-[13px] font-medium ${
        kind === "bad"
          ? "border-rose-200 bg-rose-50 text-rose-700"
          : "border-emerald-200 bg-emerald-50 text-emerald-800"
      }`}
    >
      {children}
    </p>
  );
}
