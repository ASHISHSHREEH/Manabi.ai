"use client";

import { BookOpenCheck, Download, Flame, LogIn, LogOut, UserPlus } from "lucide-react";
import type { AppView } from "@/types/question";
import { useI18n, type TranslationKey } from "@/lib/i18n";
import { NotificationBell } from "@/components/layout/NotificationBell";
import { LanguageSwitcher } from "@/components/layout/LanguageSwitcher";
import { featureEnabled, type PublicConfig } from "@/lib/contentApi";
import { usePublicConfig } from "@/lib/usePublicConfig";

interface TopNavProps {
  activeView: AppView;
  isAuthenticated: boolean;
  streakDays: number;
  profileName: string;
  onSelectView: (view: AppView) => void;
  onStartPractice: () => void;
  onExportBackup: () => void;
  onOpenProfile: () => void;
  onOpenAuth: (tab: "login" | "signup") => void;
  onLogout: () => void;
}

type NavKey = "hub" | "mock" | "quiz" | "bank" | "stats";

const NAV_ITEMS: { key: NavKey; labelKey: TranslationKey; mobileLabelKey?: TranslationKey }[] = [
  { key: "hub", labelKey: "nav.home" },
  { key: "mock", labelKey: "nav.mock", mobileLabelKey: "nav.mock.short" },
  { key: "quiz", labelKey: "nav.quiz" },
  { key: "bank", labelKey: "nav.bank" },
  { key: "stats", labelKey: "nav.stats" },
];

/** Hide nav tabs whose feature an admin has turned off (default on). Keeps the top nav and
 *  the mobile bottom bar in sync with Feature Control so a disabled area isn't reachable. */
function visibleNavItems(cfg: PublicConfig) {
  return NAV_ITEMS.filter((item) => {
    if (item.key === "mock") return featureEnabled(cfg, "mock_exams");
    if (item.key === "bank") return featureEnabled(cfg, "question_bank");
    return true;
  });
}

export function TopNav({
  activeView,
  isAuthenticated,
  streakDays,
  profileName,
  onSelectView,
  onStartPractice,
  onExportBackup,
  onOpenProfile,
  onOpenAuth,
  onLogout,
}: TopNavProps) {
  const { t } = useI18n();
  const config = usePublicConfig();
  const items = visibleNavItems(config);
  const initial = (profileName.trim()[0] || "G").toUpperCase();

  function handleNavClick(key: NavKey) {
    if (key === "quiz") {
      onStartPractice();
      return;
    }
    onSelectView(key);
  }

  return (
    <header className="sticky top-0 z-30 border-b border-indigo-100 bg-brand-soft pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex h-[54px] max-w-5xl items-center justify-between gap-2 px-4 md:gap-5 md:px-6">
        <button
          type="button"
          onClick={() => onSelectView("hub")}
          className="flex shrink-0 cursor-pointer items-center gap-2.5 text-left"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand text-white">
            <BookOpenCheck className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="text-[15px] font-semibold tracking-tight text-slate-900">
            Manabi Prep
          </span>
        </button>

        <nav aria-label="Main" className="hidden flex-1 items-center gap-1 md:flex">
          {items.map((item) => {
            const active = activeView === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => handleNavClick(item.key)}
                className={`cursor-pointer rounded-full px-3.5 py-2 text-sm font-semibold transition-colors ${
                  active
                    ? "bg-white text-brand-strong"
                    : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
                }`}
              >
                {t(item.labelKey)}
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
          {/* Students only, and never during questions or mock exams. */}
          {isAuthenticated && (activeView === "hub" || activeView === "stats") && <NotificationBell />}
          <LanguageSwitcher />

          {isAuthenticated ? (
            <>
              <span
                className="hidden items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1.5 text-[13px] font-semibold text-amber-800 sm:inline-flex"
                title={`${streakDays} day streak`}
              >
                <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{streakDays}d</span>
              </span>

              <button
                type="button"
                onClick={onExportBackup}
                aria-label={t("action.export")}
                title={t("action.exportTitle")}
                className="hidden h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-indigo-200 bg-white text-slate-700 transition-colors hover:border-indigo-300 hover:text-slate-900 md:flex"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={onOpenProfile}
                aria-label={t("action.profile")}
                title={`${profileName} · Student Account`}
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-brand text-sm font-semibold text-white transition-colors hover:bg-brand-strong"
              >
                {initial}
              </button>

              <button
                type="button"
                onClick={onLogout}
                title="Log out"
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:border-indigo-300 hover:text-slate-900"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Log Out</span>
              </button>
            </>
          ) : (
            <>
              <span className="hidden rounded-full border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 sm:inline-flex">
                Guest
              </span>
              <button
                type="button"
                onClick={() => onOpenAuth("login")}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:border-indigo-300 hover:text-slate-900"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Log In</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth("signup")}
                className="hidden h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-brand px-3 text-xs font-semibold text-white transition-colors hover:bg-brand-strong sm:inline-flex"
              >
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign Up</span>
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

interface MobileBottomNavProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  onStartPractice: () => void;
}

/** Sticky 5-tab bottom bar shown on phone viewports outside active quizzes. */
export function MobileBottomNav({
  activeView,
  onSelectView,
  onStartPractice,
}: MobileBottomNavProps) {
  const { t } = useI18n();
  const config = usePublicConfig();
  const items = visibleNavItems(config);

  function handleNavClick(key: NavKey) {
    if (key === "quiz") {
      onStartPractice();
      return;
    }
    onSelectView(key);
  }

  return (
    <nav
      aria-label="Mobile Main"
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
      className="sticky bottom-0 z-30 mt-auto grid h-16 border-t border-indigo-100 bg-brand-soft pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {items.map((item) => {
        const active = activeView === item.key;
        return (
          <button
            key={item.key}
            type="button"
            aria-current={active ? "page" : undefined}
            onClick={() => handleNavClick(item.key)}
            className={`flex cursor-pointer flex-col items-center justify-center gap-1 text-xs font-semibold transition-colors ${
              active ? "text-brand-strong" : "text-slate-600"
            }`}
          >
            <span
              className={`h-1 w-5 rounded-full ${
                active ? "bg-brand" : "bg-transparent"
              }`}
            />
            <span>{t(item.mobileLabelKey ?? item.labelKey)}</span>
          </button>
        );
      })}
    </nav>
  );
}
