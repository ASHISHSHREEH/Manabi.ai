"use client";

import { useCallback, useEffect, useState } from "react";
import { API_BASE } from "@/lib/apiBase";

// The admin console is a standalone route, intentionally separate from the student app.
// It authenticates with the SAME /auth/login endpoint (admins just also pass an MFA code)
// and stores its bearer token under its own key so it never collides with a student
// session in the main app. The real security boundary is server-side (get_current_admin,
// bearer-only, role re-read per request); this page is the convenience UI on top of it.
const ADMIN_TOKEN_KEY = "manabi_admin_token";

interface AdminUser {
  id: string;
  email: string;
  display_name: string;
  role: string;
  is_active: boolean;
  created_at: string;
  last_login_at: string | null;
  total_logins: number;
  active_sessions: number;
}

interface AdminIdentity {
  id: string;
  email: string;
  display_name: string;
  role: string;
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

export default function AdminPage() {
  const [token, setToken] = useState<string | null>(null);
  const [identity, setIdentity] = useState<AdminIdentity | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaCode, setMfaCode] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function adminFetch<T>(path: string, tok: string): Promise<T> {
    const res = await fetch(`${API_BASE}${path}`, {
      headers: { Authorization: `Bearer ${tok}` },
    });
    if (!res.ok) {
      let detail = `Request failed (${res.status})`;
      try {
        const body = (await res.json()) as { detail?: string };
        if (body?.detail) detail = body.detail;
      } catch {
        /* non-json */
      }
      const err = new Error(detail) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    return (await res.json()) as T;
  }

  const loadConsole = useCallback(async (tok: string) => {
    setLoading(true);
    setError("");
    try {
      const me = await adminFetch<AdminIdentity>("/api/v1/admin/me", tok);
      const roster = await adminFetch<AdminUser[]>("/api/v1/admin/users", tok);
      setIdentity(me);
      setUsers(roster);
    } catch (err) {
      const status = (err as { status?: number }).status;
      // 401 = token invalid/expired, 403 = not an admin account. Either way, drop it.
      localStorage.removeItem(ADMIN_TOKEN_KEY);
      setToken(null);
      setIdentity(null);
      setUsers([]);
      if (status === 403) {
        setError("That account is not an admin.");
      } else if (status === 401) {
        setError("Session expired — please sign in again.");
      } else {
        setError(err instanceof Error ? err.message : "Could not load the admin console.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  // Restore a saved admin session on load.
  useEffect(() => {
    const saved = localStorage.getItem(ADMIN_TOKEN_KEY);
    if (saved) {
      setToken(saved);
      loadConsole(saved);
    }
  }, [loadConsole]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_BASE}/api/v1/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          password,
          mfa_code: mfaCode.trim() || undefined,
        }),
      });
      if (!res.ok) {
        let detail = `Sign-in failed (${res.status})`;
        try {
          const body = (await res.json()) as { detail?: string };
          if (body?.detail) detail = body.detail;
        } catch {
          /* non-json */
        }
        throw new Error(detail);
      }
      const data = (await res.json()) as { token: string };
      localStorage.setItem(ADMIN_TOKEN_KEY, data.token);
      setPassword("");
      setMfaCode("");
      setToken(data.token);
      await loadConsole(data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setLoading(false);
    }
  }

  function handleLogout() {
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    setToken(null);
    setIdentity(null);
    setUsers([]);
    setError("");
  }

  const isAuthed = token !== null && identity !== null;

  if (!isAuthed) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-6"
        >
          <div>
            <h1 className="text-lg font-bold text-white">Admin Console</h1>
            <p className="mt-1 text-xs text-slate-400">
              Admin accounts only. Requires your authenticator code.
            </p>
          </div>

          <div className="space-y-2">
            <input
              type="email"
              required
              autoComplete="username"
              placeholder="Admin email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            <input
              type="password"
              required
              autoComplete="current-password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="6-digit code"
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm tracking-widest text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {error && (
            <p className="rounded-xl border border-rose-900 bg-rose-950/60 px-3 py-2 text-xs font-medium text-rose-300">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </main>
    );
  }

  const studentCount = users.filter((u) => u.role === "student").length;
  const adminCount = users.filter((u) => u.role === "admin").length;
  const liveNow = users.filter((u) => u.active_sessions > 0).length;

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-6 text-slate-100 sm:px-6">
      <div className="mx-auto max-w-5xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-white">Users</h1>
            <p className="text-xs text-slate-400">
              Signed in as {identity?.display_name} ({identity?.email})
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => token && loadConsole(token)}
              disabled={loading}
              className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
            >
              {loading ? "Refreshing…" : "Refresh"}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              Sign out
            </button>
          </div>
        </header>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: "Total accounts", value: users.length },
            { label: "Students", value: studentCount },
            { label: "Admins", value: adminCount },
            { label: "Logged in now", value: liveNow },
          ].map((s) => (
            <div key={s.label} className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
              <p className="text-2xl font-bold text-white">{s.value}</p>
              <p className="text-xs text-slate-400">{s.label}</p>
            </div>
          ))}
        </div>

        {error && (
          <p className="rounded-xl border border-rose-900 bg-rose-950/60 px-3 py-2 text-xs font-medium text-rose-300">
            {error}
          </p>
        )}

        <div className="overflow-x-auto rounded-2xl border border-slate-800">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
              <tr>
                <th className="px-4 py-3 font-semibold">Email</th>
                <th className="px-4 py-3 font-semibold">Name</th>
                <th className="px-4 py-3 font-semibold">Role</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Joined</th>
                <th className="px-4 py-3 font-semibold">Last login</th>
                <th className="px-4 py-3 text-right font-semibold">Logins</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 bg-slate-950">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-900/60">
                  <td className="px-4 py-3 font-medium text-white">
                    {u.email}
                    {u.active_sessions > 0 && (
                      <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-emerald-950 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                        ● online
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-300">{u.display_name}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                        u.role === "admin"
                          ? "bg-indigo-950 text-indigo-300"
                          : "bg-slate-800 text-slate-300"
                      }`}
                    >
                      {u.role}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`text-xs font-semibold ${
                        u.is_active ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {u.is_active ? "active" : "disabled"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-400">{formatWhen(u.created_at)}</td>
                  <td className="px-4 py-3 text-slate-400">{formatWhen(u.last_login_at)}</td>
                  <td className="px-4 py-3 text-right text-slate-300">{u.total_logins}</td>
                </tr>
              ))}
              {users.length === 0 && !loading && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">
                    No accounts yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </main>
  );
}
