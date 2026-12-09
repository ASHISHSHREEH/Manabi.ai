"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  Info,
  RefreshCw,
  Server,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import { StatsCard } from "@/components/admin/StatsCard";
import type { AdminIdentity, AdminOverview } from "@/components/admin/types";

interface SystemHealthViewProps {
  token: string;
}

type ProbeState = "healthy" | "down";

interface ProbeResult {
  state: ProbeState;
  latencyMs: number;
  /** HTTP status on failure (if the error carried one). */
  status?: number;
  /** Human-readable failure detail. */
  detail?: string;
}

interface HealthReport {
  api: ProbeResult;
  db: ProbeResult;
  overview: AdminOverview | null;
  checkedAt: string;
}

const REFRESH_MS = 15_000;

/** Latency buckets — these are admin-browser-to-API round trips, not server timings. */
function latencyTone(ms: number): { label: string; cls: string } {
  if (ms < 300) return { label: "Good", cls: "text-emerald-700" };
  if (ms <= 1000) return { label: "Slow", cls: "text-amber-700" };
  return { label: "Very slow", cls: "text-rose-700" };
}

/** Time a single admin probe with performance.now(); never throws — a failure is a result. */
async function probe<T>(
  path: string,
  token: string,
): Promise<{ result: ProbeResult; data: T | null }> {
  const started = performance.now();
  try {
    const data = await adminRequest<T>(path, token, { skipAuthRedirect: true });
    const latencyMs = Math.round(performance.now() - started);
    return { result: { state: "healthy", latencyMs }, data };
  } catch (e) {
    const latencyMs = Math.round(performance.now() - started);
    const status = (e as { status?: number }).status;
    const detail = e instanceof Error ? e.message : "Request failed.";
    return { result: { state: "down", latencyMs, status, detail }, data: null };
  }
}

function StatusCard({
  title,
  icon: Icon,
  result,
  healthyNote,
  downNote,
}: {
  title: string;
  icon: LucideIcon;
  result: ProbeResult;
  healthyNote: string;
  downNote: string;
}) {
  const healthy = result.state === "healthy";
  const tone = latencyTone(result.latencyMs);
  return (
    <div
      className={`admin-card rounded-2xl p-6 ${
        healthy ? "border-emerald-200" : "border-rose-200"
      }`}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            {title}
          </p>
          <div className="mt-2 flex items-center gap-2">
            {healthy ? (
              <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" />
            ) : (
              <XCircle className="h-5 w-5 text-rose-600" aria-hidden="true" />
            )}
            <span
              className={`text-lg font-bold tracking-tight ${
                healthy ? "text-emerald-700" : "text-rose-700"
              }`}
            >
              {healthy ? "Healthy" : "Down"}
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            {healthy ? healthyNote : downNote}
          </p>
          {!healthy && (
            <p className="mt-1 text-xs font-medium text-rose-700">
              {result.status ? `HTTP ${result.status}` : "No response"}
              {result.detail ? ` · ${result.detail}` : ""}
            </p>
          )}
          <p className="mt-2 text-xs font-medium">
            <span className={tone.cls}>{result.latencyMs} ms</span>{" "}
            <span className="text-slate-400">· {tone.label}</span>
          </p>
        </div>
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
            healthy
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-rose-200 bg-rose-50 text-rose-700"
          }`}
        >
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
      </div>
    </div>
  );
}

export function SystemHealthView({ token }: SystemHealthViewProps) {
  const [report, setReport] = useState<HealthReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(true);
  // Guard against overlapping probes (interval + manual) racing each other.
  const inFlight = useRef(false);

  const runProbes = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    setError("");
    try {
      // Probe A — API/auth reachability. Probe B — DB-backed read (overview hits live tables).
      const api = await probe<AdminIdentity>("/api/v1/admin/me", token);
      const db = await probe<AdminOverview>("/api/v1/admin/overview", token);
      setReport({
        api: api.result,
        db: db.result,
        overview: db.data,
        // Client-only: set inside this async handler, never during SSR render.
        checkedAt: new Date().toLocaleTimeString(),
      });
    } catch (e) {
      // Probes themselves don't throw, but keep a safety net consistent with other views.
      setError(e instanceof Error ? e.message : "Health check failed.");
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, [token]);

  // Run once on mount.
  useEffect(() => {
    runProbes();
  }, [runProbes]);

  // Auto-refresh interval — cleaned up on unmount and when toggled off.
  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(() => {
      runProbes();
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [autoRefresh, runProbes]);

  const overview = report?.overview ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500">
          {report?.checkedAt
            ? `Last checked ${report.checkedAt}`
            : "Running health check…"}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
              autoRefresh
                ? "bg-brand text-white"
                : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                autoRefresh ? "bg-white" : "bg-slate-400"
              }`}
              aria-hidden="true"
            />
            Auto-refresh {autoRefresh ? "on" : "off"}
          </button>
          <button
            type="button"
            onClick={runProbes}
            disabled={loading}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
          {error}
        </p>
      )}

      {/* Honest measurement note — these are the admin's own round trips, not server timings. */}
      <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
        <span>
          Status is derived live from real admin API calls. Latency is the{" "}
          <strong>round trip from this browser to the API</strong> (measured with{" "}
          <code>performance.now()</code>), not an internal server timing — network distance
          affects it.
        </span>
      </div>

      {loading && !report ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="admin-card h-32 animate-pulse rounded-2xl" />
          ))}
        </div>
      ) : report ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <StatusCard
              title="API / Auth"
              icon={Server}
              result={report.api}
              healthyNote="Admin API responded and the bearer token is valid (/admin/me)."
              downNote="The admin API did not respond successfully to /admin/me."
            />
            <StatusCard
              title="Database"
              icon={Database}
              result={report.db}
              healthyNote="Overview read succeeded — the live tables answered (/admin/overview)."
              downNote="The DB-backed overview read did not return successfully."
            />
          </div>

          {overview ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <StatsCard
                title="Active sessions"
                value={overview.active_now}
                badge="Live platform data"
                icon={Activity}
              />
              <StatsCard
                title="Attempts (7 days)"
                value={overview.attempts_last_7d}
                badge="Live platform data"
                icon={CheckCircle2}
              />
            </div>
          ) : (
            <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-medium text-rose-800">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-rose-600"
                aria-hidden="true"
              />
              Live platform counts are unavailable because the overview read did not
              succeed.
            </div>
          )}

          <div
            className={`flex items-center gap-2.5 rounded-2xl border p-4 text-sm font-medium ${
              report.api.state === "healthy" && report.db.state === "healthy"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-800"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                report.api.state === "healthy" && report.db.state === "healthy"
                  ? "bg-emerald-600"
                  : "bg-rose-600"
              }`}
              aria-hidden="true"
            />
            {report.api.state === "healthy" && report.db.state === "healthy"
              ? "All probes healthy · API and database responding."
              : "One or more probes are failing · platform is degraded."}
          </div>
        </>
      ) : null}
    </div>
  );
}
