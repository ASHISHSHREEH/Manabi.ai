"use client";

import { useState, type ReactNode } from "react";
import { LogOut, Menu, ShieldCheck, X } from "lucide-react";
import { ADMIN_NAV } from "@/components/admin/adminNav";
import type { AdminIdentity } from "@/components/admin/types";

interface AdminShellProps {
  identity: AdminIdentity;
  activeKey: string;
  onNavigate: (key: string) => void;
  onLogout: () => void;
  children: ReactNode;
}

// Console chrome: deep-navy grouped sidebar (collapses to a drawer on mobile) + a light
// content canvas. Palette follows the spec: nav #26364B, primary #647FA8, bg #F5F7FA.
export function AdminShell({
  identity,
  activeKey,
  onNavigate,
  onLogout,
  children,
}: AdminShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const activeLabel =
    ADMIN_NAV.flatMap((g) => g.items).find((i) => i.key === activeKey)?.label ??
    "Overview";

  function handleNavigate(key: string) {
    onNavigate(key);
    setMobileOpen(false);
  }

  const nav = (
    <nav className="flex h-full flex-col gap-5 overflow-y-auto px-3 py-4">
      <div className="flex items-center gap-2 px-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#647FA8]">
          <ShieldCheck className="h-4 w-4 text-white" aria-hidden="true" />
        </span>
        <div className="leading-tight">
          <p className="text-sm font-bold text-white">Manabi Admin</p>
          <p className="text-[11px] text-slate-400">Control Center</p>
        </div>
      </div>

      {ADMIN_NAV.map((group) => (
        <div key={group.group} className="space-y-1">
          <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {group.group}
          </p>
          {group.items.map((item) => {
            const active = item.key === activeKey;
            if (item.soon) {
              return (
                <div
                  key={item.key}
                  className="flex cursor-not-allowed items-center justify-between rounded-lg px-2.5 py-2 text-sm text-slate-500"
                  title="Coming in a later increment"
                >
                  <span>{item.label}</span>
                  <span className="rounded-full bg-white/5 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400">
                    Soon
                  </span>
                </div>
              );
            }
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleNavigate(item.key)}
                aria-current={active ? "page" : undefined}
                className={`flex w-full items-center rounded-lg px-2.5 py-2 text-left text-sm font-medium transition-colors ${
                  active
                    ? "bg-[#647FA8] text-white"
                    : "text-slate-300 hover:bg-white/5 hover:text-white"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );

  return (
    <div className="min-h-dvh bg-[#F5F7FA] text-slate-800">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 hidden w-64 bg-[#26364B] md:block">
        {nav}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setMobileOpen(false)}
            className="absolute inset-0 bg-slate-900/50"
          />
          <aside className="absolute inset-y-0 left-0 w-64 bg-[#26364B]">{nav}</aside>
        </div>
      )}

      <div className="md:pl-64">
        {/* Top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 md:px-6">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setMobileOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 md:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <h1 className="text-base font-bold text-[#26364B]">{activeLabel}</h1>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden text-right leading-tight sm:block">
              <p className="text-xs font-semibold text-slate-700">
                {identity.display_name}
              </p>
              <p className="text-[11px] text-slate-400">{identity.email}</p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-4 py-6 md:px-6">{children}</main>
      </div>

      {/* Close icon anchor for the open drawer (keeps the X reachable top-right of drawer) */}
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close menu"
          onClick={() => setMobileOpen(false)}
          className="fixed left-[216px] top-3 z-50 flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-white md:hidden"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
