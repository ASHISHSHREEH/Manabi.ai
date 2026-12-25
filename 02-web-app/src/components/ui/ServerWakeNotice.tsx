"use client";

import { useSyncExternalStore } from "react";
import { LoaderCircle, WifiOff } from "lucide-react";
import { serverWake } from "@/lib/apiFetch";
import { useI18n } from "@/lib/i18n";

/** Shown only while the app is waiting for the server; it disappears by itself. */
export function ServerWakeNotice({ className = "" }: { className?: string }) {
  const { t } = useI18n();
  const status = useSyncExternalStore(
    serverWake.subscribe,
    serverWake.getStatus,
    () => "ok" as const
  );
  if (status === "ok") return null;

  const Icon = status === "offline" ? WifiOff : LoaderCircle;
  return (
    <div
      role="status"
      className={`flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-950 ${className}`}
    >
      <Icon
        className={`mt-0.5 h-4 w-4 shrink-0 ${status === "waking" ? "animate-spin" : ""}`}
        aria-hidden="true"
      />
      <span>{t(status === "offline" ? "server.offline" : "server.waking")}</span>
    </div>
  );
}
