"use client";

import { useEffect, useState, type ComponentType } from "react";
import type { AppView } from "@/types/question";
import { useI18n } from "@/lib/i18n";
import type { NavEntry, NavKey } from "@/components/layout/navItems";

export interface TabsProps {
  items: NavEntry[];
  activeView: AppView;
  onNavigate: (key: NavKey) => void;
}

/** Main tabs on wide screens. Plain tabs of the same size work until Astryx's TopNav has
 *  loaded; phones, where these are hidden, never download it. */
export function DesktopTabs(props: TabsProps) {
  const { t } = useI18n();
  const [Tabs, setTabs] = useState<ComponentType<TabsProps> | null>(null);

  useEffect(() => {
    const wide = window.matchMedia("(min-width: 64rem)");
    let cancelled = false;
    function load() {
      if (!wide.matches) return;
      import("@/components/layout/AstryxTabs")
        .then((m) => {
          if (!cancelled) setTabs(() => m.AstryxTabs);
        })
        .catch(() => {}); // The plain tabs stay.
    }
    load();
    wide.addEventListener("change", load);
    return () => {
      cancelled = true;
      wide.removeEventListener("change", load);
    };
  }, []);

  if (Tabs) return <Tabs {...props} />;

  return (
    <nav aria-label="Main" className="flex items-center gap-1">
      {props.items.map((item) => {
        const active = props.activeView === item.key;
        return (
          <button
            key={item.key}
            type="button"
            aria-current={active ? "page" : undefined}
            onClick={() => props.onNavigate(item.key)}
            className={`cursor-pointer whitespace-nowrap rounded-lg px-3 py-1.5 text-sm ${
              active ? "bg-white font-semibold text-brand-strong" : "font-medium text-slate-600"
            }`}
          >
            {t(item.labelKey)}
          </button>
        );
      })}
    </nav>
  );
}
