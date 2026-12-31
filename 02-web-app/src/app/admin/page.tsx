"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { backendFetch } from "@/lib/apiFetch";
import { I18nProvider } from "@/lib/i18n";
import { adminRequest, setAdminUnauthorizedHandler } from "@/components/admin/adminApi";
import { AdminShell } from "@/components/admin/AdminShell";
import { AnalyticsView } from "@/components/admin/AnalyticsView";
import { AnnouncementsView } from "@/components/admin/AnnouncementsView";
import { AppLogsView } from "@/components/admin/AppLogsView";
import { AuditLogsView } from "@/components/admin/AuditLogsView";
import { FeatureControlView } from "@/components/admin/FeatureControlView";
import { LanguageSettingsView } from "@/components/admin/LanguageSettingsView";
import { LearningAnalyticsView } from "@/components/admin/LearningAnalyticsView";
import { LevelsView } from "@/components/admin/LevelsView";
import { MockExamsView } from "@/components/admin/MockExamsView";
import { PageContentView } from "@/components/admin/PageContentView";
import { OverviewView } from "@/components/admin/OverviewView";
import { QuestionsView } from "@/components/admin/QuestionsView";
import { RolesView } from "@/components/admin/RolesView";
import { SecurityView } from "@/components/admin/SecurityView";
import { SettingsView } from "@/components/admin/SettingsView";
import { SystemHealthView } from "@/components/admin/SystemHealthView";
import { StudentActivityView } from "@/components/admin/StudentActivityView";
import { StudentSupportView } from "@/components/admin/StudentSupportView";
import { UsersView } from "@/components/admin/UsersView";
import { ServerWakeNotice } from "@/components/ui/ServerWakeNotice";
import { IMPLEMENTED_KEYS } from "@/components/admin/adminNav";
import type {
  AdminIdentity,
  AdminOverview,
  AdminUser,
  StudentGroup,
} from "@/components/admin/types";

// The admin console is a standalone route, intentionally separate from the student app.
// It authenticates with the SAME /auth/login endpoint (admins just also pass an MFA code)
// and stores its bearer token under its own key so it never collides with a student
// session in the main app. The real security boundary is server-side (get_current_admin,
// bearer-only, role re-read per request); this page is the convenience UI on top of it.
const ADMIN_TOKEN_KEY = "manabi_admin_token";

export default function AdminPage() {
  const [token, setToken] = useState<string | null>(null);
  const [identity, setIdentity] = useState<AdminIdentity | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [activeKey, setActiveKey] = useState("overview");
  // The student open on the Students screen; cleared on any plain navigation, so the menu
  // always opens the list.
  const [focusStudentId, setFocusStudentId] = useState<string | null>(null);
  const [studentGroup, setStudentGroup] = useState<StudentGroup>("all");
  // When the numbers were last asked for, and a count so an old answer cannot replace a newer one.
  const loadedAt = useRef(0);
  const loadCount = useRef(0);

  const [bellVersion, setBellVersion] = useState(0);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaCode, setMfaCode] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function adminFetch<T>(path: string, tok: string): Promise<T> {
    const res = await backendFetch(path, {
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
    loadedAt.current = Date.now();
    const load = ++loadCount.current;
    setLoading(true);
    setError("");

    // Step 1 — authentication. /me is the ONLY call that gates access. It is the cheapest,
    // most stable admin endpoint, so a hiccup in a data panel can never lock an admin out.
    try {
      const me = await adminFetch<AdminIdentity>("/api/v1/admin/me", tok);
      setIdentity(me);
    } catch (err) {
      const status = (err as { status?: number }).status;
      // 401 = token invalid/expired, 403 = not an admin account. Either way, drop it.
      if (status === 401 || status === 403) {
        localStorage.removeItem(ADMIN_TOKEN_KEY);
        setToken(null);
      }
      setIdentity(null);
      setUsers([]);
      setOverview(null);
      setError(
        status === 403
          ? "That account is not an admin."
          : status === 401
            ? "Session expired — please sign in again."
            : err instanceof Error
              ? err.message
              : "Could not reach the admin API.",
      );
      setLoading(false);
      return;
    }

    // Step 2 — data panels. These load independently; a failure here surfaces as an
    // in-panel error (each view has its own retry) and must NOT bounce the admin out.
    try {
      const [roster, ov] = await Promise.all([
        adminFetch<AdminUser[]>("/api/v1/admin/users", tok),
        adminFetch<AdminOverview>("/api/v1/admin/overview", tok),
      ]);
      if (load === loadCount.current) {
        setUsers(roster);
        setOverview(ov);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Some panels could not be loaded.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  // Restore a saved admin session on load and handle mid-session 401 expiry in sub-views.
  useEffect(() => {
    setAdminUnauthorizedHandler(() => {
      localStorage.removeItem(ADMIN_TOKEN_KEY);
      setToken(null);
      setIdentity(null);
      setUsers([]);
      setOverview(null);
      setError("Session expired — please sign in again.");
    });
    const saved = localStorage.getItem(ADMIN_TOKEN_KEY);
    if (saved) {
      setToken(saved);
      loadConsole(saved);
    }
    return () => setAdminUnauthorizedHandler(null);
  }, [loadConsole]);

  // Keep the numbers current while someone looks at them: "Active now" means the last 15
  // minutes, so numbers from sign-in an hour ago would be wrong.
  const signedIn = token !== null && identity !== null;
  const showsNumbers = activeKey === "overview" || activeKey === "users";
  useEffect(() => {
    if (!signedIn || !showsNumbers || !token) return;
    const refresh = async (olderThanMs: number) => {
      if (document.hidden || Date.now() - loadedAt.current < olderThanMs) return;
      loadedAt.current = Date.now();
      const load = ++loadCount.current;
      try {
        const [roster, ov] = await Promise.all([
          adminRequest<AdminUser[]>("/api/v1/admin/users", token),
          adminRequest<AdminOverview>("/api/v1/admin/overview", token),
        ]);
        if (load !== loadCount.current) return;
        setUsers(roster);
        setOverview(ov);
        setError("");
      } catch {
        /* keep the numbers on screen; "updated" says how old they are */
      }
    };
    refresh(5_000);
    const timer = setInterval(() => refresh(55_000), 60_000);
    const onVisible = () => refresh(5_000);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [signedIn, showsNumbers, token]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await backendFetch("/api/v1/auth/login", {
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
      setActiveKey("overview");
      await loadConsole(data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    loadCount.current++; // an answer still on its way must not bring data back
    // Revoke the server session (not just the local token) so the 30-day admin session
    // row is actually killed in user_sessions. Best-effort: clear client state regardless
    // of the network result. Bearer + credentials so either auth path is revoked.
    const tok = token ?? localStorage.getItem(ADMIN_TOKEN_KEY);
    try {
      await backendFetch("/api/v1/auth/logout", {
        method: "POST",
        credentials: "include",
        headers: tok ? { Authorization: `Bearer ${tok}` } : {},
      });
    } catch {
      /* ignore network failure; still clear local state below */
    }
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    setToken(null);
    setIdentity(null);
    setUsers([]);
    setOverview(null);
    setError("");
  }

  function handleNavigate(key: string) {
    setFocusStudentId(null);
    setStudentGroup("all");
    setActiveKey(key);
  }

  function handleViewStudent(userId: string) {
    setFocusStudentId(userId);
    setActiveKey("student-activity");
  }

  function handleShowStudents(group: StudentGroup) {
    handleNavigate("student-activity");
    setStudentGroup(group);
  }

  if (!signedIn) {
    return (
      <main className="admin-canvas flex min-h-dvh items-center justify-center px-4">
        <form
          onSubmit={handleLogin}
          className="admin-card w-full max-w-sm space-y-5 rounded-2xl p-6 md:p-7"
        >
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-brand">
              Manabi Prep
            </p>
            <h1 className="mt-1 text-xl font-bold tracking-tight text-nav">Admin Console</h1>
            <p className="mt-1 text-xs text-slate-500">
              Admin accounts only. Requires your authenticator code.
            </p>
          </div>

          <div className="space-y-2.5">
            <input
              type="email"
              required
              autoComplete="username"
              placeholder="Admin email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none"
            />
            <input
              type="password"
              required
              autoComplete="current-password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none"
            />
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="6-digit code"
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm tracking-widest text-slate-900 placeholder-slate-400 focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none"
            />
          </div>

          <I18nProvider>
            <ServerWakeNotice />
          </I18nProvider>

          {error && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full cursor-pointer rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </main>
    );
  }

  const view = IMPLEMENTED_KEYS.has(activeKey) ? activeKey : "overview";

  return (
    <AdminShell
      identity={identity}
      activeKey={view}
      onNavigate={handleNavigate}
      onLogout={handleLogout}
      users={users}
      onViewStudent={handleViewStudent}
      token={token}
      bellVersion={bellVersion}
    >
      {view === "overview" && token && (
        <OverviewView
          data={overview}
          token={token}
          onViewStudent={handleViewStudent}
          onShowStudents={handleShowStudents}
          onNavigate={handleNavigate}
          loading={loading}
          error={error}
          onRefresh={() => token && loadConsole(token)}
        />
      )}
      {view === "users" && token && (
        <UsersView
          users={users}
          loading={loading}
          error={error}
          token={token}
          selfId={identity.id}
          onRefresh={() => loadConsole(token)}
        />
      )}
      {view === "roles" && token && (
        <RolesView
          token={token}
          users={users}
          selfId={identity.id}
          canManage={(identity.permissions ?? []).includes("admins.manage")}
          onRefresh={() => loadConsole(token)}
        />
      )}
      {view === "student-activity" && token && (
        <StudentActivityView
          token={token}
          studentId={focusStudentId}
          initialGroup={studentGroup}
          onSelect={setFocusStudentId}
        />
      )}
      {view === "support" && token && (
        <StudentSupportView
          token={token}
          users={users}
          selfId={identity.id}
          onRefresh={() => loadConsole(token)}
          onViewActivity={handleViewStudent}
        />
      )}
      {view === "settings" && token && <SettingsView token={token} />}
      {view === "features" && token && <FeatureControlView token={token} />}
      {view === "language" && token && <LanguageSettingsView token={token} />}
      {view === "usage" && token && <AnalyticsView token={token} />}
      {view === "learning" && token && <LearningAnalyticsView token={token} />}
      {view === "levels" && token && <LevelsView token={token} />}
      {view === "mock" && token && (
        <MockExamsView token={token} onViewStudent={handleViewStudent} />
      )}
      {view === "audit-logs" && token && <AuditLogsView token={token} />}
      {view === "app-logs" && token && <AppLogsView token={token} />}
      {view === "security" && token && <SecurityView token={token} />}
      {view === "questions" && token && <QuestionsView token={token} />}
      {view === "announcements" && token && (
        <AnnouncementsView token={token} onChanged={() => setBellVersion((v) => v + 1)} />
      )}
      {view === "page-content" && token && <PageContentView token={token} />}
      {view === "health" && token && <SystemHealthView token={token} />}
    </AdminShell>
  );
}
