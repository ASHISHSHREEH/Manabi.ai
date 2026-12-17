"use client";

import { useEffect, useState } from "react";

const PREFIX = "manabi-hub-collapse-";

/**
 * Collapsible-section state, remembered per key in localStorage. Defaults OPEN for SSR /
 * first paint (so content is never hidden before JS runs and hydration matches), then on
 * mount applies the stored preference — or collapses by default on small screens to keep
 * the hub short on mobile. Returns [open, toggle].
 */
export function useCollapsed(storageKey: string): [boolean, () => void] {
  const [open, setOpen] = useState(true);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(PREFIX + storageKey);
      if (stored === "0") setOpen(false);
      else if (stored === "1") setOpen(true);
      else if (window.matchMedia("(max-width: 767px)").matches) setOpen(false);
    } catch {
      /* storage/matchMedia unavailable — keep default open */
    }
  }, [storageKey]);

  function toggle() {
    setOpen((o) => {
      const next = !o;
      try {
        window.localStorage.setItem(PREFIX + storageKey, next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  return [open, toggle];
}
