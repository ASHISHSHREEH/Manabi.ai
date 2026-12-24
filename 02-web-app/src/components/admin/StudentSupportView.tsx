"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Ban,
  CircleCheck,
  Clock,
  Info,
  KeyRound,
  LineChart,
  LogIn,
  Mail,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import type { AdminUser, StudentActivity } from "@/components/admin/types";

interface StudentSupportViewProps {
  token: string;
  users: AdminUser[];
  selfId: string;
  /** Reload the roster after a support action (status/name change). */
  onRefresh: () => void;
  /** Jump to the full Student Activity view for this account. */
  onViewActivity: (userId: string) => void;
}

interface ResetPasswordResult {
  email: string;
  temporary_password: string;
}

const SUPPORT_WINDOW_DAYS = 30;

function formatWhen(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Student Support is a single-account triage console: find one student, see an at-a-glance
// account + engagement snapshot, and take the support actions the backend actually exposes
// (suspend / re-activate, rename, reset a password, or open their full activity). Everything
// here is built on existing admin endpoints — nothing is faked, and no action exists in the UI that the
// server can't perform.
export function StudentSupportView({
  token,
  users,
  selfId,
  onRefresh,
  onViewActivity,
}: StudentSupportViewProps) {
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activity, setActivity] = useState<StudentActivity | null>(null);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionNote, setActionNote] = useState("");
  // Shown once: the server keeps only a hash, so it is gone after leaving this student.
  const [newPassword, setNewPassword] = useState<ResetPasswordResult | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = q
      ? users.filter(
          (u) =>
            u.email.toLowerCase().includes(q) ||
            u.display_name.toLowerCase().includes(q),
        )
      : users;
    return rows.slice(0, 50);
  }, [users, query]);

  // Always derive the selected account from the freshest roster so a suspend/rename reflects
  // immediately after onRefresh updates the users prop.
  const selected = useMemo(
    () => users.find((u) => u.id === selectedId) ?? null,
    [users, selectedId],
  );

  const loadActivity = useCallback(
    async (id: string) => {
      setActivityLoading(true);
      setActivityError("");
      try {
        const d = await adminRequest<StudentActivity>(
          `/api/v1/admin/users/${id}/activity?days=${SUPPORT_WINDOW_DAYS}`,
          token,
        );
        setActivity(d);
      } catch (e) {
        setActivity(null);
        setActivityError(
          e instanceof Error ? e.message : "Could not load engagement data.",
        );
      } finally {
        setActivityLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    if (selectedId) loadActivity(selectedId);
    else setActivity(null);
  }, [selectedId, loadActivity]);

  function select(id: string) {
    setSelectedId(id);
    setActionError("");
    setActionNote("");
    setNewPassword(null);
  }

  async function toggleActive(u: AdminUser) {
    const verb = u.is_active ? "Suspend" : "Re-activate";
    const extra = u.is_active
      ? " This also signs them out of all active sessions immediately."
      : "";
    if (!window.confirm(`${verb} ${u.email}?${extra}`)) return;
    setBusy(true);
    setActionError("");
    setActionNote("");
    try {
      await adminRequest(`/api/v1/admin/users/${u.id}/status`, token, {
        method: "POST",
        body: JSON.stringify({ is_active: !u.is_active }),
      });
      setActionNote(
        u.is_active
          ? `${u.email} suspended and signed out.`
          : `${u.email} re-activated.`,
      );
      onRefresh();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Could not change status.");
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword(u: AdminUser) {
    if (
      !window.confirm(
        `Reset the password of ${u.email}? Their old password stops working and they are signed out everywhere.`,
      )
    )
      return;
    setBusy(true);
    setActionError("");
    setActionNote("");
    setNewPassword(null);
    try {
      const res = await adminRequest<ResetPasswordResult>(
        `/api/v1/admin/users/${u.id}/reset-password`,
        token,
        { method: "POST" },
      );
      // No onRefresh() here: if that reload failed, this one-time password would be lost.
      setNewPassword(res);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Could not reset the password.");
    } finally {
      setBusy(false);
    }
  }

  async function rename(u: AdminUser) {
    const name = window.prompt(`New display name for ${u.email}:`, u.display_name);
    if (name === null) return;
    if (!name.trim()) {
      setActionError("Display name cannot be empty.");
      return;
    }
    setBusy(true);
    setActionError("");
    setActionNote("");
    try {
      await adminRequest(`/api/v1/admin/users/${u.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({ display_name: name.trim() }),
      });
      setActionNote(`Display name updated to “${name.trim()}”.`);
      onRefresh();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Could not rename.");
    } finally {
      setBusy(false);
    }
  }

  const isSelf = selected?.id === selfId;

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 text-xs text-slate-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
        <span>
          Look up a student to triage an issue. From here you can{" "}
          <strong className="text-slate-800">re-activate or suspend</strong> an account
          (suspending signs them out everywhere), <strong className="text-slate-800">fix a
          display name</strong>,{" "}
          <strong className="text-slate-800">reset a forgotten password</strong>, or open their <strong className="text-slate-800">full
          activity</strong>. These are the account actions the backend supports — scores and
          answer keys stay server-side and are never editable here.
        </span>
      </div>

      {/* Student picker */}
      <div className="admin-card rounded-2xl p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search an account by email or name"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder-slate-400 focus:border-brand focus:bg-white focus:outline-none"
          />
        </div>
        <div className="mt-3 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white">
          {filtered.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-slate-400">
              {users.length === 0 ? "No accounts yet." : "No accounts match your search."}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {filtered.map((u) => (
                <li key={u.id}>
                  <button
                    type="button"
                    onClick={() => select(u.id)}
                    className={`flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-left text-sm transition-colors ${
                      selectedId === u.id
                        ? "bg-brand-soft font-semibold text-nav"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-medium">{u.email}</span>
                      {!u.is_active && (
                        <span className="shrink-0 rounded-full border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-600">
                          suspended
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-xs text-slate-500">{u.display_name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {!selected ? (
        <div className="admin-card flex items-start gap-2.5 rounded-2xl p-5 text-sm text-slate-600">
          <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
          <span>Select an account above to view its support snapshot.</span>
        </div>
      ) : (
        <>
          {/* Account snapshot */}
          <div className="admin-card rounded-2xl p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-bold text-nav">{selected.display_name}</h2>
                  <span
                    className={`rounded-md px-2 py-0.5 text-xs font-semibold capitalize ${
                      selected.role === "admin"
                        ? "border border-slate-300 bg-slate-100 text-nav"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {selected.role}
                  </span>
                  <span
                    className={`text-xs font-semibold ${
                      selected.is_active ? "text-emerald-700" : "text-rose-600"
                    }`}
                  >
                    {selected.is_active ? "active" : "suspended"}
                  </span>
                  {selected.active_sessions > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                      ● {selected.active_sessions} online
                    </span>
                  )}
                </div>
                <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-500">
                  <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                  {selected.email}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onViewActivity(selected.id)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <LineChart className="h-3.5 w-3.5" /> Full activity
                </button>
                <button
                  type="button"
                  disabled={busy || isSelf}
                  onClick={() => rename(selected)}
                  title={isSelf ? "You can't edit your own account here" : "Edit display name"}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Pencil className="h-3.5 w-3.5" /> Rename
                </button>
                {selected.role === "student" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => resetPassword(selected)}
                    title="Give this student a new password"
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <KeyRound className="h-3.5 w-3.5" /> Reset password
                  </button>
                )}
                {selected.is_active ? (
                  <button
                    type="button"
                    disabled={busy || isSelf}
                    onClick={() => toggleActive(selected)}
                    title={isSelf ? "You can't suspend your own account" : "Suspend account"}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Ban className="h-3.5 w-3.5" /> Suspend
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => toggleActive(selected)}
                    title="Re-activate account"
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <CircleCheck className="h-3.5 w-3.5" /> Re-activate
                  </button>
                )}
              </div>
            </div>

            <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> Account
                </dt>
                <dd className="mt-1 text-sm font-medium text-slate-800">
                  {selected.is_active ? "Active" : "Suspended"}
                </dd>
              </div>
              <div>
                <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <Activity className="h-3.5 w-3.5" aria-hidden="true" /> Sessions
                </dt>
                <dd className="mt-1 text-sm font-medium text-slate-800">
                  {selected.active_sessions} live · {selected.total_logins} total
                </dd>
              </div>
              <div>
                <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" /> Last login
                </dt>
                <dd className="mt-1 text-sm font-medium text-slate-800">
                  {formatWhen(selected.last_login_at)}
                </dd>
              </div>
              <div>
                <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" /> Joined
                </dt>
                <dd className="mt-1 text-sm font-medium text-slate-800">
                  {formatWhen(selected.created_at)}
                </dd>
              </div>
            </dl>

            {newPassword && (
              <div
                role="status"
                className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-950"
              >
                <p className="font-semibold">New password for {newPassword.email}</p>
                <p className="mt-1 select-all font-mono text-base font-bold tracking-wide">
                  {newPassword.temporary_password}
                </p>
                <p className="mt-1">
                  Copy it now and send it to the student privately. It is not shown again.
                </p>
              </div>
            )}

            {(actionError || actionNote) && (
              <p
                className={`mt-4 rounded-xl border px-3 py-2 text-xs font-medium ${
                  actionError
                    ? "border-rose-200 bg-rose-50 text-rose-700"
                    : "border-emerald-200 bg-emerald-50 text-emerald-700"
                }`}
              >
                {actionError || actionNote}
              </p>
            )}
          </div>

          {/* Engagement context (last 30 days) */}
          <div className="admin-card rounded-2xl p-6">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-nav">
                Engagement · last {SUPPORT_WINDOW_DAYS} days
              </h3>
              <button
                type="button"
                onClick={() => selectedId && loadActivity(selectedId)}
                disabled={activityLoading}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${activityLoading ? "animate-spin" : ""}`} />
                Refresh
              </button>
            </div>

            {activityError ? (
              <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
                {activityError}
              </p>
            ) : activityLoading && !activity ? (
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="h-20 animate-pulse rounded-xl bg-slate-100" />
                ))}
              </div>
            ) : activity ? (
              <>
                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Answered
                    </p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                      {activity.total_answered}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Accuracy
                    </p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                      {activity.accuracy_pct}%
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Mock attempts
                    </p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                      {activity.recent_mocks.length}
                    </p>
                  </div>
                </div>
                {activity.total_answered === 0 && activity.recent_mocks.length === 0 && (
                  <p className="mt-3 text-xs text-slate-500">
                    No study activity recorded in this window — useful context if the student
                    reports they “can’t get started”.
                  </p>
                )}
              </>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
