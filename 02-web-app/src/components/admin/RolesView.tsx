"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Info, RefreshCw, ShieldCheck } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import type {
  AdminRolesCatalog,
  AdminUser,
} from "@/components/admin/types";

interface RolesViewProps {
  token: string;
  users: AdminUser[];
  selfId: string;
  /** Whether the current admin holds admins.manage (else the controls are read-only). */
  canManage: boolean;
  onRefresh: () => void;
}

const PERM_LABELS: Record<string, string> = {
  "users.manage": "Users",
  "admins.manage": "Admins",
  "content.manage": "Content",
  "questions.manage": "Questions",
  "settings.manage": "Settings",
};

const ROLE_OPTIONS = ["owner", "manager", "editor", "analyst"] as const;

export function RolesView({ token, users, selfId, canManage, onRefresh }: RolesViewProps) {
  const [catalog, setCatalog] = useState<AdminRolesCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [note, setNote] = useState("");

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const cat = await adminRequest<AdminRolesCatalog>("/api/v1/admin/roles", token);
      setCatalog(cat);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load roles.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  const admins = users.filter((u) => u.role === "admin");

  async function changeRole(u: AdminUser, role: string) {
    setBusyId(u.id);
    setError("");
    setNote("");
    try {
      await adminRequest(`/api/v1/admin/users/${u.id}/admin-role`, token, {
        method: "POST",
        body: JSON.stringify({ admin_role: role }),
      });
      setNote(
        `${u.email} is now ${role}. If they were signed in, they'll need to sign in again.`,
      );
      onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change role.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 text-xs text-slate-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
        <span>
          Admin roles restrict which <strong>actions</strong> an admin may take — every admin
          can still view the console. Enforcement is server-side. Changing a role signs that
          admin out so the new limits take effect immediately. You can&apos;t change your own
          role, and the platform always keeps at least one <strong>owner</strong>.
        </span>
      </div>

      {/* Permission matrix */}
      <div className="admin-card rounded-2xl p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-nav">Role permissions</h2>
          <button
            type="button"
            onClick={loadCatalog}
            disabled={loading}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
        </div>

        {error && (
          <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
            {error}
          </p>
        )}

        {catalog && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Role</th>
                  {catalog.all_permissions.map((p) => (
                    <th key={p} className="px-3 py-2.5 text-center font-semibold">
                      {PERM_LABELS[p] ?? p}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {catalog.roles.map((r) => (
                  <tr key={r.role} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5">
                      <span className="font-semibold capitalize text-nav">{r.role}</span>
                      <p className="text-[11px] text-slate-400">{r.label}</p>
                    </td>
                    {catalog.all_permissions.map((p) => (
                      <td key={p} className="px-3 py-2.5 text-center">
                        {r.permissions.includes(p) ? (
                          <Check
                            className="mx-auto h-4 w-4 text-emerald-600"
                            aria-label="allowed"
                          />
                        ) : (
                          <span className="text-slate-300" aria-label="not allowed">
                            —
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Admin roster with role assignment */}
      <div className="admin-card rounded-2xl p-6">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-brand" aria-hidden="true" />
          <h2 className="text-sm font-bold text-nav">Admin accounts</h2>
        </div>

        {note && (
          <p className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">
            {note}
          </p>
        )}

        {!canManage && (
          <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
            Your role can view this page but not change admin roles.
          </p>
        )}

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Admin</th>
                <th className="px-4 py-2.5 font-semibold">Status</th>
                <th className="px-4 py-2.5 font-semibold">Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {admins.map((u) => {
                const isSelf = u.id === selfId;
                return (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-nav">{u.email}</p>
                      <p className="text-[11px] text-slate-400">
                        {u.display_name}
                        {isSelf ? " · you" : ""}
                      </p>
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`text-xs font-semibold ${
                          u.is_active ? "text-emerald-700" : "text-rose-600"
                        }`}
                      >
                        {u.is_active ? "active" : "suspended"}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <select
                        value={u.admin_role ?? "owner"}
                        disabled={!canManage || isSelf || busyId === u.id}
                        onChange={(e) => changeRole(u, e.target.value)}
                        className="cursor-pointer rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold capitalize text-slate-800 focus:border-brand focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400"
                      >
                        {ROLE_OPTIONS.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                );
              })}
              {admins.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-4 py-8 text-center text-sm text-slate-400">
                    No admin accounts.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
