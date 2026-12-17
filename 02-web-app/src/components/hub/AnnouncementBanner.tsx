"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { fetchActiveAnnouncements, type PublicAnnouncement } from "@/lib/contentApi";

// Dismissals are remembered per-announcement in localStorage so a closed banner stays
// closed across reloads. Non-authoritative UI state only.
const DISMISS_KEY = "manabi_dismissed_announcements";

const STYLE: Record<
  PublicAnnouncement["level"],
  { wrap: string; icon: typeof Info; iconCls: string }
> = {
  info: {
    wrap: "border-sky-200 bg-sky-50 text-sky-900",
    icon: Info,
    iconCls: "text-sky-600",
  },
  warning: {
    wrap: "border-amber-200 bg-amber-50 text-amber-950",
    icon: AlertTriangle,
    iconCls: "text-amber-600",
  },
  success: {
    wrap: "border-emerald-200 bg-emerald-50 text-emerald-950",
    icon: CheckCircle2,
    iconCls: "text-emerald-600",
  },
};

function loadDismissed(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(DISMISS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

/** Renders active, non-dismissed announcements as banners at the top of the hub. Fetches
 *  itself (public endpoint) so it can drop in without threading props through the app. */
export function AnnouncementBanner() {
  const [items, setItems] = useState<PublicAnnouncement[]>([]);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());

  useEffect(() => {
    setDismissed(loadDismissed());
    let cancelled = false;
    fetchActiveAnnouncements().then((rows) => {
      if (!cancelled) setItems(rows);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function dismiss(id: string) {
    setDismissed((prev) => {
      const next = new Set(prev);
      next.add(id);
      try {
        window.localStorage.setItem(DISMISS_KEY, JSON.stringify([...next]));
      } catch {
        /* storage unavailable — dismissal is best-effort */
      }
      return next;
    });
  }

  const visible = items.filter((a) => !dismissed.has(a.id));
  if (visible.length === 0) return null;

  return (
    <div className="flex flex-col gap-2.5">
      {visible.map((a) => {
        const style = STYLE[a.level] ?? STYLE.info;
        const Icon = style.icon;
        return (
          <section
            key={a.id}
            className={`flex items-start gap-3 rounded-2xl border px-4 py-3 ${style.wrap}`}
          >
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${style.iconCls}`} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="m-0 text-sm font-semibold">{a.title}</p>
              {a.body && (
                <p className="m-0 mt-0.5 whitespace-pre-line text-[13px] opacity-90">
                  {a.body}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(a.id)}
              aria-label="Dismiss announcement"
              className="shrink-0 cursor-pointer rounded-lg p-1 opacity-60 transition-opacity hover:opacity-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </section>
        );
      })}
    </div>
  );
}
