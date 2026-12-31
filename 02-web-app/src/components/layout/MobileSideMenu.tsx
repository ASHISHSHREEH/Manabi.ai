"use client";

import { Download, LogIn, LogOut, UserPlus, UserRound } from "lucide-react";
import { MobileNav } from "@astryxdesign/core/MobileNav";
import { SideNav, SideNavItem, SideNavRenderContext, SideNavSection } from "@astryxdesign/core/SideNav";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import type { AppView } from "@/types/question";
import { useI18n } from "@/lib/i18n";
import { LEVEL_TABS } from "@/lib/levels";
import type { NavEntry, NavKey } from "@/components/layout/navItems";

interface MobileSideMenuProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  siteName: string;
  items: NavEntry[];
  activeView: AppView;
  selectedExam: string;
  isAuthenticated: boolean;
  onNavigate: (key: NavKey) => void;
  onSelectExam: (exam: string) => void;
  onOpenProfile: () => void;
  onExportBackup: () => void;
  onOpenAuth: (tab: "login" | "signup") => void;
  onLogout: () => void;
}

/** Phone menu: Astryx's SideNav inside its slide-out drawer. */
export function MobileSideMenu({
  isOpen,
  onOpenChange,
  siteName,
  items,
  activeView,
  selectedExam,
  isAuthenticated,
  onNavigate,
  onSelectExam,
  onOpenProfile,
  onExportBackup,
  onOpenAuth,
  onLogout,
}: MobileSideMenuProps) {
  const { t } = useI18n();

  function choose(action: () => void) {
    return () => {
      onOpenChange(false);
      action();
    };
  }

  return (
    <Theme theme={neutralTheme} mode="light">
      <MobileNav
        isOpen={isOpen}
        onOpenChange={onOpenChange}
        side="start"
        width={288}
        header={siteName}
        label={t("nav.menu")}
      >
        {/* The drawer supplies the frame, so SideNav renders only its contents. */}
        <SideNavRenderContext value="drawer-content">
          <SideNav
            footer={
              <SideNavSection title={t("nav.account")}>
                {isAuthenticated ? (
                  <>
                    <SideNavItem size="lg" icon={UserRound} label={t("action.profile")} onClick={choose(onOpenProfile)} />
                    <SideNavItem size="lg" icon={Download} label={t("action.export")} onClick={choose(onExportBackup)} />
                    <SideNavItem size="lg" icon={LogOut} label={t("action.logout")} onClick={choose(onLogout)} />
                  </>
                ) : (
                  <>
                    <SideNavItem size="lg" icon={LogIn} label={t("action.login")} onClick={choose(() => onOpenAuth("login"))} />
                    <SideNavItem size="lg" icon={UserPlus} label={t("action.signup")} onClick={choose(() => onOpenAuth("signup"))} />
                  </>
                )}
              </SideNavSection>
            }
          >
            <div role="group" aria-labelledby="menu-level-title" className="px-2 pb-3">
              <div id="menu-level-title" className="pb-2 text-xs font-semibold text-slate-600">
                {t("nav.level")}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {LEVEL_TABS.map((lvl) => {
                  const active = selectedExam === lvl.id;
                  return (
                    <button
                      key={lvl.id}
                      type="button"
                      aria-pressed={active}
                      onClick={choose(() => onSelectExam(lvl.id))}
                      className={`h-11 cursor-pointer rounded-xl border text-sm font-semibold transition-colors ${
                        active
                          ? "border-brand bg-brand text-white"
                          : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {lvl.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>
            {items.map((item) => {
              const active = activeView === item.key;
              return (
                <SideNavItem
                  key={item.key}
                  size="lg"
                  icon={item.icon}
                  label={t(item.labelKey)}
                  isSelected={active}
                  className={active ? "bg-brand-soft text-brand-strong" : undefined}
                  onClick={choose(() => onNavigate(item.key))}
                />
              );
            })}
          </SideNav>
        </SideNavRenderContext>
      </MobileNav>
    </Theme>
  );
}
