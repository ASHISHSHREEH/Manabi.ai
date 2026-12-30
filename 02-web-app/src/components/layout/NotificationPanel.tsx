"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, X } from "lucide-react";
import { AnnouncementBanner } from "@/components/layout/AnnouncementBanner";
import { customTone } from "@/lib/announcementTone";
import type { PublicAnnouncement } from "@/lib/contentApi";
import { useI18n } from "@/lib/i18n";
import { notificationKey } from "@/lib/notifications";

interface NotificationPanelProps {
  items: PublicAnnouncement[];
  /** Keys that were new when the panel opened. */
  fresh: string[];
  onClose: () => void;
}

/** The list of announcements; choosing one shows it in full. */
export function NotificationPanel({ items, fresh, onClose }: NotificationPanelProps) {
  const { t, locale } = useI18n();
  const [openedId, setOpenedId] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const opened = items.find((n) => n.id === openedId) ?? null;

  // Moving between the list and one announcement removes the focused button.
  useEffect(() => {
    panelRef.current?.focus();
  }, [openedId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  function dateOf(n: PublicAnnouncement): string {
    const iso = n.starts_at ?? n.updated_at;
    if (!iso) return "";
    const d = new Date(iso);
    return d.toDateString() === new Date().toDateString()
      ? d.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" })
      : d.toLocaleDateString(locale, { month: "short", day: "numeric" });
  }

  /** Text before the date: a tone's name, since colour alone says nothing to some readers. */
  function toneOf(n: PublicAnnouncement): string {
    const tone = customTone(n);
    return tone ? `${tone.name} · ` : "";
  }

  return (
    <>
      {/* Click-away backdrop */}
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onClose}
        className="fixed inset-0 z-40 cursor-default"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-label={t("notif.title")}
        tabIndex={-1}
        className="fixed inset-x-3 top-[calc(62px+env(safe-area-inset-top))] z-50 flex max-h-[70dvh] flex-col rounded-3xl border border-slate-200 bg-white p-4 shadow-xl outline-none sm:absolute sm:inset-x-auto sm:right-0 sm:top-[calc(100%+10px)] sm:w-96"
      >
        <div className="flex items-center justify-between gap-3">
          {opened ? (
            <button
              type="button"
              onClick={() => setOpenedId(null)}
              className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 text-sm font-semibold text-brand"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              {t("notif.back")}
            </button>
          ) : (
            <h1 className="m-0 text-2xl font-semibold tracking-tight text-slate-900">
              {t("notif.title")}
            </h1>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={t("notif.close")}
            className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-slate-100 text-slate-700 hover:bg-slate-200"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-3 min-h-0 overflow-y-auto">
          {opened ? (
            <AnnouncementBanner
              tone={opened}
              title={<span className="break-words">{opened.title}</span>}
              description={<span className="break-words">{`${toneOf(opened)}${dateOf(opened)}`}</span>}
            >
              {opened.body ? (
                <p className="m-0 whitespace-pre-line break-words text-sm leading-relaxed text-slate-800">
                  {opened.body}
                </p>
              ) : null}
            </AnnouncementBanner>
          ) : items.length === 0 ? (
            <p className="m-0 py-8 text-center text-sm text-slate-500">{t("notif.empty")}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {items.map((n) => (
                <li key={n.id} className="relative">
                  <AnnouncementBanner
                    tone={n}
                    title={<span className="line-clamp-1 break-all">{n.title}</span>}
                    description={
                      <span className="line-clamp-1 break-all">
                        {fresh.includes(notificationKey(n)) && (
                          <strong className="font-semibold capitalize">{t("notif.new")} · </strong>
                        )}
                        {toneOf(n)}
                        {dateOf(n)}
                        {n.body && ` · ${n.body}`}
                      </span>
                    }
                  />
                  {/* Covers the banner, which cannot be a button itself. */}
                  <button
                    type="button"
                    onClick={() => setOpenedId(n.id)}
                    aria-label={n.title}
                    className="absolute inset-0 cursor-pointer rounded-xl transition-colors hover:bg-slate-900/5"
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}
