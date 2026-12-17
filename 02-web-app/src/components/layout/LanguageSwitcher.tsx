"use client";

import { useState } from "react";
import { Check, Globe } from "lucide-react";
import { LOCALES, useI18n } from "@/lib/i18n";
import { usePublicConfig } from "@/lib/usePublicConfig";

/** Compact navy-nav dropdown for switching UI language (EN / 日本語 / ने). */
export function LanguageSwitcher() {
  const { locale, setLocale, t } = useI18n();
  const config = usePublicConfig();
  const [open, setOpen] = useState(false);

  // Only offer languages the admin has enabled. The current locale is always kept so a
  // student already using a since-disabled language isn't stranded mid-session.
  const locales = LOCALES.filter(
    (l) => config.languages.includes(l.code) || l.code === locale,
  );

  const current = locales.find((l) => l.code === locale) ?? locales[0];

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("nav.language")}
        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-2.5 text-[13px] font-semibold text-slate-200 transition-colors hover:border-white/25 hover:bg-white/10 hover:text-white"
      >
        <Globe className="h-4 w-4" aria-hidden="true" />
        <span className="hidden sm:inline">{current.native}</span>
      </button>

      {open && (
        <>
          {/* Click-away backdrop */}
          <button
            type="button"
            aria-hidden="true"
            tabIndex={-1}
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-40 cursor-default"
          />
          <div
            role="menu"
            className="absolute right-0 top-[calc(100%+6px)] z-50 w-40 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
          >
            {locales.map((l) => {
              const active = l.code === locale;
              return (
                <button
                  key={l.code}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => {
                    setLocale(l.code);
                    setOpen(false);
                  }}
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-slate-50 ${
                    active ? "font-semibold text-brand" : "font-medium text-slate-700"
                  }`}
                >
                  <span>{l.label}</span>
                  {active && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
