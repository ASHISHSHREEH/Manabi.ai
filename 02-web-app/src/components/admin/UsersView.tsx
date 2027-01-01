"use client";

import { useMemo, useState } from "react";
import { Ban, CircleCheck, Download, Pencil, RefreshCw, Search, ShieldPlus, ShieldX, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { adminRequest } from "@/components/admin/adminApi";
import type { AdminUser, GrantAdminResult } from "@/components/admin/types";
import { downloadCsv, toCsv } from "@/lib/csv";

interface UsersViewProps {
  users: AdminUser[];
  loading: boolean;
  error: string;
  token: string;
  selfId: string;
  onRefresh: () => void;
}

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

// Rows drawn at once, so the page stays quick with hundreds of students.
const PAGE_SIZE = 50;

type RoleFilter = "all" | "student" | "admin";

export function UsersView({
  users,
  loading,
  error,
  token,
  selfId,
  onRefresh,
}: UsersViewProps) {
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const [grant, setGrant] = useState<GrantAdminResult | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== "all" && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.email.toLowerCase().includes(q) ||
        u.display_name.toLowerCase().includes(q)
      );
    });
  }, [users, query, roleFilter]);

  function exportCsv() {
    const csv = toCsv(
      ["email", "name", "role", "status", "joined", "last login", "last active", "logins"],
      filtered.map((u) => [
        u.email,
        u.display_name,
        u.role,
        u.is_active ? "active" : "disabled",
        u.created_at,
        u.last_login_at ?? "",
        u.last_active_at ?? "",
        u.total_logins,
      ]),
    );
    downloadCsv("manabi-accounts", csv);
  }

  async function handleGrant(u: AdminUser) {
    if (
      !window.confirm(
        `Make ${u.email} an admin? They'll get full admin access and need to enrol an authenticator (you'll get the setup code next).`,
      )
    ) {
      return;
    }
    setBusyId(u.id);
    setActionError("");
    try {
      const result = await adminRequest<GrantAdminResult>(
        `/api/v1/admin/users/${u.id}/grant-admin`,
        token,
        { method: "POST" },
      );
      setGrant(result);
      onRefresh();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Could not grant admin.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRevoke(u: AdminUser) {
    if (!window.confirm(`Revoke admin access from ${u.email}?`)) return;
    setBusyId(u.id);
    setActionError("");
    try {
      await adminRequest(`/api/v1/admin/users/${u.id}/revoke-admin`, token, {
        method: "POST",
      });
      onRefresh();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Could not revoke admin.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleActive(u: AdminUser) {
    const verb = u.is_active ? "Suspend" : "Re-activate";
    if (!window.confirm(`${verb} ${u.email}?`)) return;
    setBusyId(u.id);
    setActionError("");
    try {
      await adminRequest(`/api/v1/admin/users/${u.id}/status`, token, {
        method: "POST",
        body: JSON.stringify({ is_active: !u.is_active }),
      });
      onRefresh();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Could not change status.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRename(u: AdminUser) {
    const name = window.prompt(`New display name for ${u.email}:`, u.display_name);
    if (name === null) return;
    if (!name.trim()) {
      setActionError("Display name cannot be empty.");
      return;
    }
    setBusyId(u.id);
    setActionError("");
    try {
      await adminRequest(`/api/v1/admin/users/${u.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({ display_name: name.trim() }),
      });
      onRefresh();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Could not rename.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setVisible(PAGE_SIZE);
            }}
            placeholder="Search by email or name"
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder-slate-400 focus:border-brand focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1.5">
          {(["all", "student", "admin"] as RoleFilter[]).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => {
                setRoleFilter(r);
                setVisible(PAGE_SIZE);
              }}
              className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-semibold capitalize transition-colors ${
                roleFilter === r
                  ? "bg-brand text-white"
                  : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              {r}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
        <button
          type="button"
          onClick={exportCsv}
          disabled={filtered.length === 0}
          title="Download the accounts in this list for Excel or Google Sheets"
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          <Download className="h-3.5 w-3.5" /> Download list
        </button>
      </div>

      {(error || actionError) && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
          {actionError || error}
        </p>
      )}

      <p className="text-xs text-slate-500">
        Showing {Math.min(visible, filtered.length)} of {filtered.length} account
        {filtered.length === 1 ? "" : "s"}
      </p>

      <div className="admin-card overflow-x-auto rounded-2xl">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 font-semibold">Email</th>
              <th className="px-4 py-3 font-semibold">Name</th>
              <th className="px-4 py-3 font-semibold">Role</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold">Last active</th>
              <th className="px-4 py-3 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && users.length === 0 &&
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={`sk-${i}`}>
                  {Array.from({ length: 6 }).map((_, c) => (
                    <td key={c} className="px-4 py-3">
                      <div className="h-3.5 w-full max-w-[140px] animate-pulse rounded bg-slate-100" />
                    </td>
                  ))}
                </tr>
              ))}
            {filtered.slice(0, visible).map((u) => {
              const isSelf = u.id === selfId;
              return (
                <tr key={u.id} className="hover:bg-slate-50/80">
                  <td className="px-4 py-3 font-medium text-nav">
                    {u.email}
                    {u.active_now && (
                      <span className="ml-2 inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                        ● active now
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{u.display_name}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                        u.role === "admin"
                          ? "border border-slate-300 bg-slate-100 text-nav"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {u.role}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`text-xs font-semibold ${
                        u.is_active ? "text-emerald-700" : "text-rose-600"
                      }`}
                    >
                      {u.is_active ? "active" : "disabled"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-500">{formatWhen(u.last_active_at)}</td>
                  <td className="px-4 py-3">
                    {isSelf ? (
                      <div className="text-right text-xs text-slate-400">you</div>
                    ) : (
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          disabled={busyId === u.id}
                          onClick={() => handleRename(u)}
                          title="Edit display name"
                          className="cursor-pointer rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-brand disabled:opacity-40"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === u.id}
                          onClick={() => handleToggleActive(u)}
                          title={u.is_active ? "Suspend account" : "Re-activate account"}
                          className="cursor-pointer rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-40"
                        >
                          {u.is_active ? (
                            <Ban className="h-4 w-4 hover:text-rose-600" />
                          ) : (
                            <CircleCheck className="h-4 w-4 text-emerald-600" />
                          )}
                        </button>
                        {u.role === "admin" ? (
                          <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => handleRevoke(u)}
                            title="Revoke admin"
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                          >
                            <ShieldX className="h-3.5 w-3.5" /> Revoke
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => handleGrant(u)}
                            title="Make admin"
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-indigo-200 bg-brand-soft px-2 py-1 text-xs font-semibold text-brand-strong hover:bg-indigo-100 disabled:opacity-50"
                          >
                            <ShieldPlus className="h-3.5 w-3.5" /> Admin
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && !loading && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-400">
                  {users.length === 0 ? "No accounts yet." : "No accounts match your filters."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {filtered.length > visible && (
        <button
          type="button"
          onClick={() => setVisible((n) => n + PAGE_SIZE)}
          className="w-full cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          Show {Math.min(PAGE_SIZE, filtered.length - visible)} more
        </button>
      )}

      {/* One-time MFA enrolment handoff for a newly-granted admin. */}
      {grant && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]">
          <div className="admin-card w-full max-w-md rounded-2xl p-6 shadow-xl">
            <div className="flex items-start justify-between">
              <h3 className="text-base font-bold text-nav">
                Admin granted — enrol MFA
              </h3>
              <button
                type="button"
                onClick={() => setGrant(null)}
                aria-label="Close"
                className="cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-2 text-sm text-slate-600">
              <strong className="text-slate-900">{grant.email}</strong> is now an admin. Give
              them this one-time setup key to add in their authenticator app (Google Authenticator
              / Authy / 1Password). It won&apos;t be shown again.
            </p>
            <div className="mt-3 flex justify-center rounded-xl border border-slate-200 bg-white p-4">
              <QRCodeSVG value={grant.otpauth_uri} size={176} includeMargin />
            </div>
            <p className="mt-2 text-center text-xs text-slate-500">
              Scan with a phone authenticator app, or enter the key manually:
            </p>
            <div className="mt-1">
              <code className="block break-all rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800">
                {grant.mfa_secret}
              </code>
            </div>
            <p className="mt-3 text-xs text-slate-500">
              They log in with their existing password plus the 6-digit code from this key.
            </p>
            <button
              type="button"
              onClick={() => setGrant(null)}
              className="mt-4 w-full cursor-pointer rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-strong"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
