"use client";

import { useEffect, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { motion } from "framer-motion";
import { LogOut, Menu, Search } from "lucide-react";
import { ADMIN_NAV } from "@/components/admin/adminNav";
import { AdminBell } from "@/components/admin/AdminBell";
import { AdminCommandPalette } from "@/components/admin/AdminCommandPalette";
import type { AdminIdentity, AdminUser } from "@/components/admin/types";

// Astryx is heavy, so the menu loads after sign-in, not with the sign-in form.
const AdminSideNav = dynamic(
  () => import("@/components/admin/AdminSideNav").then((m) => m.AdminSideNav),
  { ssr: false },
);
const AdminDrawer = dynamic(
  () => import("@/components/admin/AdminSideNav").then((m) => m.AdminDrawer),
  { ssr: false },
);

interface AdminShellProps {
  identity: AdminIdentity;
  activeKey: string;
  onNavigate: (key: string) => void;
  onLogout: () => void;
  users: AdminUser[];
  onViewStudent: (userId: string) => void;
  token: string;
  /** Changes when announcements were edited here, so the bell looks again at once. */
  bellVersion: number;
  children: ReactNode;
}

// Light layout, like the student site:
// - subdued off-white/gray canvas (#f6f7f9) & crisp white cards
// - white side menu & dark ink hierarchy (slate-900)
// - indigo accent (#4f46e5) on active navigation & primary actions
export function AdminShell({
  identity,
  activeKey,
  onNavigate,
  onLogout,
  users,
  onViewStudent,
  token,
  bellVersion,
  children,
}: AdminShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Global ⌘K / Ctrl+K opens the command palette from anywhere in the console.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const activeLabel =
    ADMIN_NAV.flatMap((g) => g.items).find((i) => i.key === activeKey)?.label ??
    "Overview";

  function handleNavigate(key: string) {
    onNavigate(key);
    setMobileOpen(false);
  }

  return (
    <div className="admin-canvas min-h-dvh">
      <aside className="fixed inset-y-0 left-0 hidden w-[261px] border-r border-slate-200 bg-white md:block">
        <AdminSideNav activeKey={activeKey} onNavigate={handleNavigate} />
      </aside>

      <AdminDrawer
        isOpen={mobileOpen}
        onOpenChange={setMobileOpen}
        activeKey={activeKey}
        onNavigate={handleNavigate}
      />

      <div className="md:pl-[261px]">
        {/* Top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 md:px-6">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              aria-label="Open menu"
              aria-haspopup="dialog"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen(true)}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 md:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <h1 className="text-base font-bold tracking-tight text-nav">{activeLabel}</h1>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open command palette"
              className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden rounded border border-slate-300 bg-white px-1.5 py-0.5 font-sans text-[10px] font-semibold text-slate-500 sm:inline">
                ⌘K
              </kbd>
            </button>
            <AdminBell key={bellVersion} token={token} />
            <div className="hidden max-w-60 text-right leading-tight lg:block">
              <p className="truncate text-xs font-semibold text-slate-900">{identity.display_name}</p>
              <p className="truncate text-[11px] text-slate-500">{identity.email}</p>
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

      <AdminCommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        activeKey={activeKey}
        onNavigate={onNavigate}
        onLogout={onLogout}
        users={users}
        onViewStudent={onViewStudent}
      />
    </div>
  );
}
