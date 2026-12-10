"use client";

import { useCallback, useEffect, useState } from "react";
import { Info, RefreshCw } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import type {
  PlatformFlagItem,
  PlatformFlagsResponse,
  PlatformSettings,
} from "@/components/admin/types";

interface LanguageSettingsViewProps {
  token: string;
}

function codeOf(key: string): string {
  return key.startsWith("lang.") ? key.slice(5) : key;
}

export function LanguageSettingsView({ token }: LanguageSettingsViewProps) {
  const [flags, setFlags] = useState<PlatformFlagItem[]>([]);
  const [defaultLang, setDefaultLang] = useState("en");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [res, settings] = await Promise.all([
        adminRequest<PlatformFlagsResponse>("/api/v1/admin/platform-flags", token),
        adminRequest<PlatformSettings>("/api/v1/admin/settings", token),
      ]);
      setFlags(res.flags);
      setDefaultLang(settings.default_language);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load language settings.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const languages = flags.filter((f) => f.group === "language");

  async function toggle(flag: PlatformFlagItem) {
    setBusyKey(flag.key);
    setError("");
    setNote("");
    try {
      const res = await adminRequest<PlatformFlagsResponse>(
        `/api/v1/admin/platform-flags/${flag.key}`,
        token,
        { method: "PUT", body: JSON.stringify({ enabled: !flag.enabled }) },
      );
      setFlags(res.flags);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update language.");
    } finally {
      setBusyKey(null);
    }
  }

  async function changeDefault(code: string) {
    setBusyKey("default");
    setError("");
    setNote("");
    try {
      const updated = await adminRequest<PlatformSettings>("/api/v1/admin/settings", token, {
        method: "PUT",
        body: JSON.stringify({ default_language: code }),
      });
      setDefaultLang(updated.default_language);
      setNote("Default language updated.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change default language.");
    } finally {
      setBusyKey(null);
    }
  }

  const enabledCodes = languages.filter((l) => l.enabled).map((l) => codeOf(l.key));

  return (
    <div className="max-w-2xl space-y-5">
      <div className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 text-xs text-slate-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
        <span>
          Choose which interface languages students can pick and the default. Enabled
          languages appear in the app&apos;s language switcher. This governs the{" "}
          <strong>interface</strong>, not a claim that all question content is translated.
        </span>
      </div>

      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-500">{enabledCodes.length} enabled</p>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>

      {error && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
          {error}
        </p>
      )}
      {note && (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-700">
          {note}
        </p>
      )}

      {loading && flags.length === 0 ? (
        <div className="admin-card h-48 animate-pulse rounded-2xl" />
      ) : (
        <>
          <div className="admin-card rounded-2xl p-6">
            <h2 className="text-sm font-bold text-nav">Available languages</h2>
            <div className="mt-2 divide-y divide-slate-100">
              {languages.map((l) => {
                const code = codeOf(l.key);
                const isDefault = code === defaultLang;
                return (
                  <label key={l.key} className="flex items-center justify-between gap-4 py-3.5">
                    <span>
                      <span className="text-sm font-semibold text-nav">{l.label}</span>
                      <span className="ml-2 text-xs text-slate-400">{code}</span>
                      {isDefault && (
                        <span className="ml-2 rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-semibold text-brand-strong">
                          default
                        </span>
                      )}
                    </span>
                    <input
                      type="checkbox"
                      checked={l.enabled}
                      disabled={busyKey === l.key || isDefault}
                      title={isDefault ? "Change the default below before disabling this" : undefined}
                      onChange={() => toggle(l)}
                      className="h-4 w-4 cursor-pointer rounded border-slate-300 text-brand focus:ring-brand/30 disabled:cursor-not-allowed"
                    />
                  </label>
                );
              })}
            </div>
          </div>

          <div className="admin-card rounded-2xl p-6">
            <h2 className="text-sm font-bold text-nav">Default language</h2>
            <p className="mt-1 text-xs text-slate-500">
              New visitors start in this language. Only enabled languages can be the default.
            </p>
            <select
              value={defaultLang}
              disabled={busyKey === "default"}
              onChange={(e) => changeDefault(e.target.value)}
              className="mt-3 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand focus:outline-none disabled:opacity-50"
            >
              {languages
                .filter((l) => l.enabled)
                .map((l) => (
                  <option key={l.key} value={codeOf(l.key)}>
                    {l.label}
                  </option>
                ))}
            </select>
          </div>
        </>
      )}
    </div>
  );
}
