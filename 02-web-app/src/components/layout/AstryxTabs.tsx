"use client";

import { Theme } from "@astryxdesign/core/theme";
import { TopNav, TopNavItem } from "@astryxdesign/core/TopNav";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { useI18n } from "@/lib/i18n";
import type { TabsProps } from "@/components/layout/DesktopTabs";

/** Astryx's TopNav. Heavy, so DesktopTabs loads it on wide screens only. */
export function AstryxTabs({ items, activeView, onNavigate }: TabsProps) {
  const { t } = useI18n();
  return (
    <Theme theme={neutralTheme} mode="light">
      <TopNav label="Main" className="p-0">
        {items.map((item) => {
          const active = activeView === item.key;
          return (
            <TopNavItem
              key={item.key}
              label={t(item.labelKey)}
              isSelected={active}
              onClick={() => onNavigate(item.key)}
              className={`whitespace-nowrap ${
                active ? "bg-white text-brand-strong" : "text-slate-600 hover:text-slate-900"
              }`}
            />
          );
        })}
      </TopNav>
    </Theme>
  );
}
