"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Info, Lock, Plus, RefreshCw, Save, ShieldCheck, Trash2 } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import type { AdminRolesCatalog, AdminUser } from "@/components/admin/types";

interface RolesViewProps {
  token: string;
  users: AdminUser[];
  selfId: string;
  /** Whether the current admin holds admins.manage (else everything is read-only). */
  canManage: boolean;
  onRefresh: () => void;
}

const OWNER = "owner";

function sameSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const s = new Set(a);
  return b.every((x) => s.has(x));
}

export function RolesView({ token, users, selfId, canManage, onRefresh }: RolesViewProps) {
  const [catalog, setCatalog] = useState<AdminRolesCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  // Per-role working copy of permissions (role name -> permission keys).
  const [draft, setDraft] = useState<Record<string, string[]>>({});

  // New-role form.
  const [newName, setNewName] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [newPerms, setNewPerms] = useState<string[]>([]);
  const [showCreate, setShowCreate] = useState(false);

  const applyCatalog = useCallback((cat: AdminRolesCatalog) => {
    setCatalog(cat);
    setDraft(Object.fromEntries(cat.roles.map((r) => [r.role, [...r.permissions]])));
  }, []);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const cat = await adminRequest<AdminRolesCatalog>("/api/v1/admin/roles", token);
      applyCatalog(cat);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load roles.");
    } finally {
      setLoading(false);
    }
  }, [token, applyCatalog]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  const allPerms = catalog?.all_permissions ?? [];
  const labels = catalog?.permission_labels ?? {};
  const admins = useMemo(() => users.filter((u) => u.role === "admin"), [users]);

  function toggleDraft(role: string, perm: string) {
    setNote("");
    setDraft((d) => {
      const cur = new Set(d[role] ?? []);
      if (cur.has(perm)) cur.delete(perm);
      else cur.add(perm);
      return { ...d, [role]: [...cur] };
    });
  }

  async function saveRole(role: string) {
    setBusy(`role:${role}`);
    setError("");
    setNote("");
    try {
      const cat = await adminRequest<AdminRolesCatalog>(`/api/v1/admin/roles/${role}`, token, {
        method: "PUT",
        body: JSON.stringify({ permissions: draft[role] ?? [] }),
      });
      applyCatalog(cat);
      setNote(`Saved “${role}” permissions.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save role.");
    } finally {
      setBusy(null);
    }
  }

  async function createRole() {
    setBusy("create");
    setError("");
    setNote("");
    try {
      const cat = await adminRequest<AdminRolesCatalog>("/api/v1/admin/roles", token, {
        method: "POST",
        body: JSON.stringify({ name: newName.trim(), label: newLabel.trim(), permissions: newPerms }),
      });
      applyCatalog(cat);
      setNewName("");
      setNewLabel("");
      setNewPerms([]);
      setShowCreate(false);
      setNote("Role created.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create role.");
    } finally {
      setBusy(null);
    }
  }

  async function deleteRole(role: string) {
    if (!window.confirm(`Delete the “${role}” role?`)) return;
    setBusy(`role:${role}`);
    setError("");
    setNote("");
    try {
      const cat = await adminRequest<AdminRolesCatalog>(`/api/v1/admin/roles/${role}`, token, {
        method: "DELETE",
      });
      applyCatalog(cat);
      setNote(`Deleted “${role}”.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete role.");
    } finally {
      setBusy(null);
    }
  }

  async function changeAssignment(u: AdminUser, role: string) {
    setBusy(`user:${u.id}`);
    setError("");
    setNote("");
    try {
      await adminRequest(`/api/v1/admin/users/${u.id}/admin-role`, token, {
        method: "POST",
        body: JSON.stringify({ admin_role: role }),
      });
      setNote(`${u.email} is now ${role}. If signed in, they'll need to sign in again.`);
      onRefresh();
      loadCatalog(); // refresh in-use counts
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change role.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 text-xs text-slate-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
        <span>
          Roles bundle <strong>what an admin can change</strong> — every admin can still view
          the console, and enforcement is server-side. Toggle a permission and press Save.{" "}
          <strong>Owner</strong> is locked to full access so the platform can never lock itself
          out. Changing an admin&apos;s role signs them out so new limits apply at once.
        </span>
      </div>

      {error && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
          {error}
        </p>
      )}
      {note && (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-700">
          {note}
        </p>
      )}
      {!canManage && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
          Your role can view this page but not edit roles or assignments.
        </p>
      )}

      {/* Editable permission matrix */}
      <div className="admin-card rounded-2xl p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-nav">Roles & permissions</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadCatalog}
              disabled={loading}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
            </button>
            {canManage && (
              <button
                type="button"
                onClick={() => setShowCreate((v) => !v)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-strong"
              >
                <Plus className="h-3.5 w-3.5" /> New role
              </button>
            )}
          </div>
        </div>

        {catalog && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Role</th>
                  {allPerms.map((p) => (
                    <th key={p} className="px-3 py-2.5 text-center font-semibold">
                      {labels[p] ?? p}
                    </th>
                  ))}
                  <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {catalog.roles.map((r) => {
                  const locked = r.role === OWNER;
                  const current = draft[r.role] ?? r.permissions;
                  const original = r.permissions;
                  const dirty = !locked && !sameSet(current, original);
                  const rowBusy = busy === `role:${r.role}`;
                  return (
                    <tr key={r.role} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5">
                        <span className="inline-flex items-center gap-1.5 font-semibold capitalize text-nav">
                          {locked && <Lock className="h-3 w-3 text-slate-400" aria-hidden="true" />}
                          {r.role}
                        </span>
                        <p className="text-[11px] text-slate-400">
                          {r.label}
                          {r.is_system ? " · built-in" : ""}
                          {r.in_use > 0 ? ` · ${r.in_use} in use` : ""}
                        </p>
                      </td>
                      {allPerms.map((p) => {
                        const checked = locked ? true : current.includes(p);
                        return (
                          <td key={p} className="px-3 py-2.5 text-center">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={locked || !canManage || rowBusy}
                              onChange={() => toggleDraft(r.role, p)}
                              aria-label={`${r.role}: ${labels[p] ?? p}`}
                              className="h-4 w-4 cursor-pointer rounded border-slate-300 text-brand focus:ring-brand/30 disabled:cursor-not-allowed"
                            />
                          </td>
                        );
                      })}
                      <td className="px-4 py-2.5">
                        <div className="flex items-center justify-end gap-1.5">
                          {!locked && canManage && (
                            <button
                              type="button"
                              onClick={() => saveRole(r.role)}
                              disabled={!dirty || rowBusy}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-brand px-2.5 py-1 text-xs font-semibold text-white hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Save className="h-3.5 w-3.5" /> Save
                            </button>
                          )}
                          {!r.is_system && canManage && (
                            <button
                              type="button"
                              onClick={() => deleteRole(r.role)}
                              disabled={rowBusy || r.in_use > 0}
                              title={r.in_use > 0 ? "Reassign its admins first" : "Delete role"}
                              className="cursor-pointer rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                          {locked && (
                            <span className="text-[11px] text-slate-400">locked</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {showCreate && canManage && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              New role
            </h3>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-semibold text-slate-600">
                  Name <span className="font-normal text-slate-400">(lowercase)</span>
                </span>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value.toLowerCase())}
                  placeholder="e.g. reviewer"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-slate-600">Label</span>
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="Short description"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand focus:outline-none"
                />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap gap-3">
              {allPerms.map((p) => (
                <label key={p} className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={newPerms.includes(p)}
                    onChange={(e) =>
                      setNewPerms((prev) =>
                        e.target.checked ? [...prev, p] : prev.filter((x) => x !== p),
                      )
                    }
                    className="h-4 w-4 rounded border-slate-300 text-brand focus:ring-brand/30"
                  />
                  {labels[p] ?? p}
                </label>
              ))}
            </div>
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="cursor-pointer rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={createRole}
                disabled={busy === "create" || newName.trim().length < 2}
                className="cursor-pointer rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-40"
              >
                {busy === "create" ? "Creating…" : "Create role"}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Admin roster with role assignment */}
      <div className="admin-card rounded-2xl p-6">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-brand" aria-hidden="true" />
          <h2 className="text-sm font-bold text-nav">Admin accounts</h2>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Assign a role to each admin. Your own row is locked — another admin changes yours.
        </p>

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
                const isOwner = (u.admin_role ?? OWNER) === OWNER;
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
                        value={u.admin_role ?? OWNER}
                        disabled={!canManage || isSelf || isOwner || busy === `user:${u.id}`}
                        onChange={(e) => changeAssignment(u, e.target.value)}
                        title={
                          isOwner
                            ? "The owner role is locked and can't be changed"
                            : isSelf
                              ? "You can't change your own role"
                              : undefined
                        }
                        className="cursor-pointer rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold capitalize text-slate-800 focus:border-brand focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400"
                      >
                        {(catalog?.roles ?? []).map((r) => (
                          <option key={r.role} value={r.role}>
                            {r.role}
                          </option>
                        ))}
                      </select>
                      {isOwner && (
                        <p className="mt-1 text-[10px] font-medium text-slate-400">locked</p>
                      )}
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
