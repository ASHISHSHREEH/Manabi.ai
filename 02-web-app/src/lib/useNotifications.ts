"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { PublicAnnouncement } from "@/lib/contentApi";
import { notificationKey, unseenKeys } from "@/lib/notifications";
import { loadSeenNotifications, saveSeenNotifications, type NotificationFeed } from "@/lib/storage";

const CHECK_EVERY_MS = 5 * 60_000;
// Switching tabs back and forth must not send a request each time.
const MIN_GAP_MS = 60_000;

/** Announcements as notifications. Checks again every few minutes and when the reader comes
 *  back to the tab, never while the tab is hidden. `load` must be stable between renders and
 *  give null on failure. */
export function useNotifications(
  load: () => Promise<PublicAnnouncement[] | null>,
  feed: NotificationFeed,
) {
  const [items, setItems] = useState<PublicAnnouncement[]>([]);
  const [seen, setSeen] = useState<string[]>([]);

  useEffect(() => {
    setSeen(loadSeenNotifications(feed));
    let cancelled = false;
    let lastCheck = 0;
    const check = () => {
      if (document.hidden || Date.now() - lastCheck < MIN_GAP_MS) return;
      lastCheck = Date.now();
      void load().then((rows) => {
        if (rows && !cancelled) setItems(rows);
      });
    };
    check();
    const timer = setInterval(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [load, feed]);

  const unseen = useMemo(() => unseenKeys(items, seen), [items, seen]);

  // Keeping only what is shown now stops the saved list from growing forever.
  const markAllSeen = useCallback(() => {
    if (items.length === 0) return;
    const keys = items.map(notificationKey);
    setSeen(keys);
    saveSeenNotifications(feed, keys);
  }, [items, feed]);

  return { items, unseen, markAllSeen };
}
