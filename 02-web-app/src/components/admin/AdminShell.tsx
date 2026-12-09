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

// Dark glassmorphic console chrome: frosted sidebar + sticky top bar over ambient glow.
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
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-500 shadow-lg shadow-indigo-500/25">
          <ShieldCheck className="h-4 w-4 text-white" aria-hidden="true" />
        </span>
        <div className="leading-tight">
          <p className="text-sm font-bold text-white">Manabi Admin</p>
          <p className="text-[11px] text-white/50">Control Center</p>
        </div>
      </div>

      {ADMIN_NAV.map((group) => (
        <div key={group.group} className="space-y-1">
          <p className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-white/40">
            {group.group}
          </p>
          {group.items.map((item) => {
            const active = item.key === activeKey;
            if (item.soon) {
              return (
                <div
                  key={item.key}
                  className="flex cursor-not-allowed items-center justify-between rounded-xl px-2.5 py-2 text-sm text-white/30"
                  title="Coming in a later increment"
                >
                  <span>{item.label}</span>
                  <span className="rounded-full border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] font-semibold text-white/40">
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
                className={`flex w-full cursor-pointer items-center rounded-xl px-2.5 py-2 text-left text-sm font-medium transition-all ${
                  active
                    ? "bg-gradient-to-r from-indigo-500 to-violet-500 text-white shadow-md shadow-indigo-500/25"
                    : "text-white/65 hover:bg-white/[0.06] hover:text-white"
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
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 hidden w-64 border-r border-white/10 bg-slate-950/70 backdrop-blur-xl md:block">
        {nav}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setMobileOpen(false)}
            className="absolute inset-0 bg-black/70 backdrop-blur-xs"
          />
          <aside className="absolute inset-y-0 left-0 w-64 border-r border-white/10 bg-slate-950/95 backdrop-blur-xl">
            {nav}
          </aside>
        </div>
      )}

      <div className="md:pl-64">
        {/* Top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-white/10 bg-slate-950/60 px-4 backdrop-blur-xl md:px-6">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setMobileOpen(true)}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white/80 hover:bg-white/10 md:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <h1 className="text-base font-bold text-white">{activeLabel}</h1>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden text-right leading-tight sm:block">
              <p className="text-xs font-semibold text-white">{identity.display_name}</p>
              <p className="text-[11px] text-white/50">{identity.email}</p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-semibold text-white/80 transition-colors hover:bg-white/10 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-4 py-6 md:px-6">
          <motion.div
            key={activeKey}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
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
