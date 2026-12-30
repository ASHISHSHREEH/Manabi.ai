"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { Bell } from "lucide-react";
import { fetchActiveAnnouncements, type PublicAnnouncement } from "@/lib/contentApi";
import { useI18n } from "@/lib/i18n";
import type { NotificationFeed } from "@/lib/storage";
import { useNotifications } from "@/lib/useNotifications";

// The panel brings in Astryx, so it only loads when the bell is first opened.
const NotificationPanel = dynamic(
  () => import("@/components/layout/NotificationPanel").then((m) => m.NotificationPanel),
  { ssr: false },
);

interface NotificationBellProps {
  load?: () => Promise<PublicAnnouncement[] | null>;
  feed?: NotificationFeed;
}

/** Header bell. It swings and shows a red dot until what is new is opened. */
export function NotificationBell({
  load = fetchActiveAnnouncements,
  feed = "student",
}: NotificationBellProps) {
  const { t } = useI18n();
  const { items, unseen, markAllSeen } = useNotifications(load, feed);
  const [open, setOpen] = useState(false);
  // What was new when the panel opened, so those rows can still say "new".
  const [fresh, setFresh] = useState<string[]>([]);
  const bellRef = useRef<HTMLButtonElement>(null);

  function openPanel() {
    setFresh(unseen);
    markAllSeen();
    setOpen(true);
  }

  function closePanel() {
    markAllSeen(); // anything that arrived while the panel was open was on screen
    setOpen(false);
    bellRef.current?.focus();
  }

  const hasNew = unseen.length > 0;

  return (
    <div className="relative">
      <button
        ref={bellRef}
        type="button"
        onClick={open ? closePanel : openPanel}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={
          hasNew ? `${t("notif.title")}, ${unseen.length} ${t("notif.new")}` : t("notif.title")
        }
        className="relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-indigo-200 bg-white text-slate-700 transition-colors hover:border-indigo-300 hover:text-slate-900"
      >
        <Bell
          className={`bell h-[18px] w-[18px] ${hasNew ? "bell-swing" : ""}`}
          aria-hidden="true"
        />
        {hasNew && (
          <span
            data-testid="bell-dot"
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-brand-soft bg-red-600"
          />
        )}
      </button>
      {open && <NotificationPanel items={items} fresh={fresh} onClose={closePanel} />}
    </div>
  );
}
