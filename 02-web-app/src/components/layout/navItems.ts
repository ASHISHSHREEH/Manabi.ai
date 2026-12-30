import { BarChart3, FileText, Home, Library, PenLine, type LucideIcon } from "lucide-react";
import { featureEnabled, type PublicConfig } from "@/lib/contentApi";
import type { TranslationKey } from "@/lib/i18n";

export type NavKey = "hub" | "mock" | "quiz" | "bank" | "stats";

export interface NavEntry {
  key: NavKey;
  labelKey: TranslationKey;
  mobileLabelKey?: TranslationKey;
  icon: LucideIcon;
}

const NAV_ITEMS: NavEntry[] = [
  { key: "hub", labelKey: "nav.home", icon: Home },
  { key: "mock", labelKey: "nav.mock", mobileLabelKey: "nav.mock.short", icon: FileText },
  { key: "quiz", labelKey: "nav.quiz", icon: PenLine },
  { key: "bank", labelKey: "nav.bank", icon: Library },
  { key: "stats", labelKey: "nav.stats", icon: BarChart3 },
];

/** Hide nav entries whose feature an admin has turned off (default on). Keeps the top nav, the
 *  phone side menu and the bottom bar in sync with Feature Control. */
export function visibleNavItems(cfg: PublicConfig): NavEntry[] {
  return NAV_ITEMS.filter((item) => {
    if (item.key === "mock") return featureEnabled(cfg, "mock_exams");
    if (item.key === "bank") return featureEnabled(cfg, "question_bank");
    return true;
  });
}
