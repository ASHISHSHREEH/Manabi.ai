"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CornerDownLeft, LogOut, Search, User } from "lucide-react";
import { ADMIN_NAV } from "@/components/admin/adminNav";
import type { AdminUser } from "@/components/admin/types";

interface AdminCommandPaletteProps {
  open: boolean;
  onClose: () => void;
  activeKey: string;
  onNavigate: (key: string) => void;
  onLogout: () => void;
  /** Roster used for the student quick-search (only surfaced once the admin types). */
  users: AdminUser[];
  /** Jump to Student Activity focused on the chosen account. */
  onViewStudent: (userId: string) => void;
}

/** Cap on student rows so a large roster can't flood the palette. */
const MAX_USER_RESULTS = 6;

interface PaletteEntry {
  id: string;
  label: string;
  hint: string;
  disabled: boolean;
  run?: () => void;
}

// A keyboard-first launcher for the admin console. Opened with ⌘K / Ctrl+K (see
// AdminShell), it lets an admin jump to any view or sign out without reaching for the
// sidebar. "Soon" views appear greyed so the palette stays an honest map of the console —
// they can be found by search but never selected.
export function AdminCommandPalette({
  open,
  onClose,
  activeKey,
  onNavigate,
  onLogout,
  users,
  onViewStudent,
}: AdminCommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const entries = useMemo<PaletteEntry[]>(() => {
    const navEntries = ADMIN_NAV.flatMap((group) =>
      group.items.map((item) => ({
        id: `nav:${item.key}`,
        label: item.label,
        hint:
          item.key === activeKey
            ? `${group.group} · current`
            : item.soon
              ? `${group.group} · soon`
              : group.group,
        disabled: Boolean(item.soon),
        run: () => onNavigate(item.key),
      })),
    );
    return [
      ...navEntries,
      {
        id: "action:signout",
        label: "Sign out",
        hint: "Session",
        disabled: false,
        run: onLogout,
      },
    ];
  }, [activeKey, onNavigate, onLogout]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    const navMatches = entries.filter(
      (e) =>
        e.label.toLowerCase().includes(q) || e.hint.toLowerCase().includes(q),
    );
    // Student quick-search is query-gated so an empty palette stays a short menu.
    const userMatches: PaletteEntry[] = users
      .filter(
        (u) =>
          u.email.toLowerCase().includes(q) ||
          u.display_name.toLowerCase().includes(q),
      )
      .slice(0, MAX_USER_RESULTS)
      .map((u) => ({
        id: `user:${u.id}`,
        label: u.email,
        hint: u.role === "admin" ? "Admin · activity" : "Student · activity",
        disabled: false,
        run: () => onViewStudent(u.id),
      }));
    return [...navMatches, ...userMatches];
  }, [entries, query, users, onViewStudent]);

  // Only enabled rows participate in arrow-key selection.
  const selectable = useMemo(() => filtered.filter((e) => !e.disabled), [filtered]);
  const activeId = selectable[activeIndex]?.id;

  // Reset query + focus the input each time the palette opens.
  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      // Defer so the element exists and autofocus wins over the global key handler.
      const t = setTimeout(() => inputRef.current?.focus(), 0);
      return () => clearTimeout(t);
    }
  }, [open]);

  // Keep the highlighted index in range as the filtered set shrinks/grows.
  useEffect(() => {
    setActiveIndex((i) => Math.min(i, Math.max(0, selectable.length - 1)));
  }, [selectable.length]);

  // Keep the active row scrolled into view.
  useEffect(() => {
    if (!activeId || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-entry-id="${activeId}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  function choose(entry: PaletteEntry | undefined) {
    if (!entry || entry.disabled) return;
    entry.run?.();
    onClose();
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (selectable.length ? (i + 1) % selectable.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) =>
        selectable.length ? (i - 1 + selectable.length) % selectable.length : 0,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(selectable[activeIndex]);
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
          onKeyDown={handleKeyDown}
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
        >
          <button
            type="button"
            aria-label="Close command palette"
            onClick={onClose}
            className="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]"
          />

          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-center gap-2.5 border-b border-slate-100 px-4">
              <Search className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Jump to a view or action…"
                className="w-full bg-transparent py-3.5 text-sm text-slate-900 placeholder-slate-400 focus:outline-none"
                autoComplete="off"
                spellCheck={false}
              />
            </div>

            <ul ref={listRef} className="max-h-72 overflow-y-auto p-2">
              {filtered.length === 0 && (
                <li className="px-3 py-6 text-center text-sm text-slate-400">
                  No matches for “{query.trim()}”.
                </li>
              )}
              {filtered.map((entry) => {
                const isActive = entry.id === activeId;
                const isSignout = entry.id === "action:signout";
                const isUser = entry.id.startsWith("user:");
                return (
                  <li key={entry.id}>
                    <button
                      type="button"
                      data-entry-id={entry.id}
                      disabled={entry.disabled}
                      onClick={() => choose(entry)}
                      onMouseMove={() => {
                        const idx = selectable.findIndex((s) => s.id === entry.id);
                        if (idx >= 0) setActiveIndex(idx);
                      }}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors ${
                        entry.disabled
                          ? "cursor-not-allowed text-slate-400"
                          : isActive
                            ? "bg-brand text-white"
                            : "cursor-pointer text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        {isSignout && (
                          <LogOut
                            className={`h-3.5 w-3.5 shrink-0 ${isActive ? "text-white" : "text-slate-400"}`}
                            aria-hidden="true"
                          />
                        )}
                        {isUser && (
                          <User
                            className={`h-3.5 w-3.5 shrink-0 ${isActive ? "text-white" : "text-slate-400"}`}
                            aria-hidden="true"
                          />
                        )}
                        <span className="truncate font-medium">{entry.label}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        <span
                          className={`text-[11px] ${
                            isActive ? "text-white/70" : "text-slate-400"
                          }`}
                        >
                          {entry.hint}
                        </span>
                        {isActive && (
                          <CornerDownLeft
                            className="h-3.5 w-3.5 text-white/80"
                            aria-hidden="true"
                          />
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2 text-[11px] text-slate-400">
              <span>
                <kbd className="font-sans">↑</kbd> <kbd className="font-sans">↓</kbd> navigate
                · <kbd className="font-sans">↵</kbd> select
              </span>
              <span>
                <kbd className="font-sans">esc</kbd> close
              </span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
