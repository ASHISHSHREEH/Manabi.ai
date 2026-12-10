"use client";

import { useCallback, useEffect, useState } from "react";
import { Info, RefreshCw } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import type { PlatformFlagItem, PlatformFlagsResponse } from "@/components/admin/types";

interface FeatureControlViewProps {
  token: string;
}

function Toggle({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={onChange}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
        checked ? "bg-brand" : "bg-slate-300"
      } ${disabled ? "cursor-not-allowed" : "cursor-pointer"}`}
    >
      <span
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-xs transition-all ${
          checked ? "left-[22px]" : "left-0.5"
        }`}
      />
    </button>
  );
}

export function FeatureControlView({ token }: FeatureControlViewProps) {
  const [flags, setFlags] = useState<PlatformFlagItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await adminRequest<PlatformFlagsResponse>(
        "/api/v1/admin/platform-flags",
        token,
      );
      setFlags(res.flags);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load feature flags.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  async function toggle(flag: PlatformFlagItem) {
    setBusyKey(flag.key);
    setError("");
    try {
      const res = await adminRequest<PlatformFlagsResponse>(
        `/api/v1/admin/platform-flags/${flag.key}`,
        token,
        { method: "PUT", body: JSON.stringify({ enabled: !flag.enabled }) },
      );
      setFlags(res.flags);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update flag.");
    } finally {
      setBusyKey(null);
    }
  }

  const features = flags.filter((f) => f.group === "feature");

  return (
    <div className="max-w-2xl space-y-5">
      <div className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 text-xs text-slate-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
        <span>
          Turn student-facing features on or off platform-wide. Changes are enforced — a
          disabled feature is actually hidden in the student app (via the public config the
          app reads), not just flagged here.
        </span>
      </div>

      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-500">{features.length} features</p>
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

      {loading && flags.length === 0 ? (
        <div className="admin-card h-48 animate-pulse rounded-2xl" />
      ) : (
        <div className="admin-card divide-y divide-slate-100 rounded-2xl px-6">
          {features.map((f) => (
            <label
              key={f.key}
              className="flex items-start justify-between gap-4 py-4"
            >
              <span>
                <span className="block text-sm font-semibold text-nav">{f.label}</span>
                <span className="mt-0.5 block text-xs text-slate-500">{f.description}</span>
              </span>
              <Toggle
                checked={f.enabled}
                disabled={busyKey === f.key}
                onChange={() => toggle(f)}
              />
            </label>
          ))}
          {features.length === 0 && (
            <p className="py-6 text-center text-sm text-slate-400">No feature flags.</p>
          )}
        </div>
      )}
    </div>
  );
}
