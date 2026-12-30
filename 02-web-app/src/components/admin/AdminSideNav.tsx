"use client";

import { ShieldCheck } from "lucide-react";
import { MobileNav } from "@astryxdesign/core/MobileNav";
import { SideNav, SideNavItem, SideNavRenderContext, SideNavSection } from "@astryxdesign/core/SideNav";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { ADMIN_NAV } from "@/components/admin/adminNav";

interface AdminMenuProps {
  activeKey: string;
  onNavigate: (key: string) => void;
}

function Brand() {
  return (
    <div className="flex items-center gap-2.5 px-2 py-1">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-white">
        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
      </span>
      <div className="leading-tight">
        <p className="text-sm font-bold text-slate-900">Manabi Admin</p>
        <p className="text-[11px] text-slate-600">Control Center</p>
      </div>
    </div>
  );
}

function menuSections({ activeKey, onNavigate }: AdminMenuProps, size: "md" | "lg") {
  return ADMIN_NAV.map((group) => (
    <SideNavSection key={group.group} title={group.group}>
      {group.items.map((item) => {
        const active = item.key === activeKey;
        return (
          <SideNavItem
            key={item.key}
            size={size}
            icon={item.icon}
            label={item.label}
            isSelected={active}
            isDisabled={item.soon}
            endContent={item.soon ? "Soon" : undefined}
            className={active ? "bg-brand-soft text-brand-strong" : undefined}
            onClick={() => onNavigate(item.key)}
          />
        );
      })}
    </SideNavSection>
  ));
}

/** Admin menu on wide screens: Astryx's SideNav, always open. */
export function AdminSideNav(props: AdminMenuProps) {
  return (
    <Theme theme={neutralTheme} mode="light">
      <SideNav aria-label="Admin" className="h-dvh bg-white" header={<Brand />}>
        {menuSections(props, "md")}
      </SideNav>
    </Theme>
  );
}

/** The same menu on phones, in Astryx's slide-out drawer. */
export function AdminDrawer({
  isOpen,
  onOpenChange,
  ...props
}: AdminMenuProps & { isOpen: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Theme theme={neutralTheme} mode="light">
      <MobileNav isOpen={isOpen} onOpenChange={onOpenChange} side="start" width={288} header={<Brand />} label="Admin menu">
        <SideNavRenderContext value="drawer-content">
          <SideNav>{menuSections(props, "lg")}</SideNav>
        </SideNavRenderContext>
      </MobileNav>
    </Theme>
  );
}
