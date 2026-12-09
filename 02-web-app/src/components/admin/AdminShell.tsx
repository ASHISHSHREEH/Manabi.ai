"use client";

import { useState, type ReactNode } from "react";
import { motion } from "framer-motion";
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

// 60-30-10 minimalist layout:
// - 60% subdued off-white/gray canvas (#f6f7f9) & crisp white cards
// - 30% deep navy sidebar & dark ink hierarchy (#0e1a38 / slate-900)
// - 10% high-contrast indigo accent (#4f46e5) on active navigation & primary actions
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
    <nav className="flex h-full flex-col gap-5 overflow-y-auto px-3 py-5">
      <div className="flex items-center gap-2.5 px-2">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-white shadow-xs">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="leading-tight">
          <p className="text-sm font-bold text-white">Manabi Admin</p>
          <p className="text-[11px] text-slate-400">Control Center</p>
        </div>
      </div>

      {ADMIN_NAV.map((group) => (
        <div key={group.group} className="space-y-1">
          <p className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {group.group}
          </p>
          {group.items.map((item) => {
            const active = item.key === activeKey;
            if (item.soon) {
              return (
                <div
                  key={item.key}
                  className="flex cursor-not-allowed items-center justify-between rounded-xl px-2.5 py-2 text-sm text-slate-500"
                  title="Coming in a later increment"
                >
                  <span>{item.label}</span>
                  <span className="rounded-full border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400">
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
                className={`flex w-full cursor-pointer items-center rounded-xl px-2.5 py-2 text-left text-sm font-medium transition-colors ${
                  active
                    ? "bg-brand text-white shadow-xs"
                    : "text-slate-300 hover:bg-nav-soft hover:text-white"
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
    <div className="admin-canvas min-h-dvh">
      {/* Desktop sidebar (30% secondary navy anchor) */}
      <aside className="fixed inset-y-0 left-0 hidden w-64 border-r border-nav-border bg-nav md:block">
        {nav}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setMobileOpen(false)}
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-[1px]"
          />
          <aside className="absolute inset-y-0 left-0 w-64 border-r border-nav-border bg-nav">
            {nav}
          </aside>
        </div>
      )}

      <div className="md:pl-64">
        {/* Top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm md:px-6">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setMobileOpen(true)}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 md:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <h1 className="text-base font-bold tracking-tight text-nav">{activeLabel}</h1>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden text-right leading-tight sm:block">
              <p className="text-xs font-semibold text-slate-900">{identity.display_name}</p>
              <p className="text-[11px] text-slate-500">{identity.email}</p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-4 py-6 md:px-6 md:py-8">
          <motion.div
            key={activeKey}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            {children}
          </motion.div>
        </main>
      </div>

      {/* Close icon anchor for the open drawer */}
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close menu"
          onClick={() => setMobileOpen(false)}
          className="fixed left-[216px] top-3 z-50 flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-white md:hidden"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
