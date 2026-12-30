"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { Bell } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useNotifications } from "@/lib/useNotifications";

// The panel brings in Astryx, so it only loads when the bell is first opened.
const NotificationPanel = dynamic(
  () => import("@/components/layout/NotificationPanel").then((m) => m.NotificationPanel),
  { ssr: false },
);

/** Header bell. It rings now and then while there is something the student has not looked
 *  at. */
export function NotificationBell() {
  const { t } = useI18n();
  const { items, unseen, markAllSeen } = useNotifications();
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
        className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/5 text-slate-200 transition-colors hover:border-white/25 hover:bg-white/10 hover:text-white"
      >
        {/* The key restarts the ring at once when something new arrives. */}
        <Bell
          key={unseen.join()}
          className={`bell h-[18px] w-[18px] ${hasNew ? "bell-ring" : ""}`}
          aria-hidden="true"
        />
      </button>
      {open && <NotificationPanel items={items} fresh={fresh} onClose={closePanel} />}
    </div>
  );
}
