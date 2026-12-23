import { API_BASE } from "@/lib/apiBase";
import { createServerWake, SERVER_UNREACHABLE_MESSAGE } from "@/lib/serverWake";

const PROBE_TIMEOUT_MS = 30_000;

export const serverWake = createServerWake({
  probe: async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    try {
      const res = await fetch(`${API_BASE}/health`, {
        cache: "no-store",
        signal: controller.signal,
      });
      // Check the body too: while booting, Render can answer with its own "loading" page.
      const body = (await res.json()) as { status?: string };
      return res.ok && body.status === "ok";
    } finally {
      clearTimeout(timer);
    }
  },
  isOnline: () => navigator.onLine,
});

/**
 * fetch() for the backend: waits for a sleeping server first, then sends the request once.
 * `timeoutMs` counts from when the request is sent, not from the start of the wait.
 */
export async function backendFetch(
  path: string,
  init: RequestInit = {},
  timeoutMs?: number
): Promise<Response> {
  await serverWake.ensureAwake();
  const controller = new AbortController();
  const timer =
    timeoutMs === undefined ? undefined : setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}${path}`, { ...init, signal: controller.signal });
    serverWake.markAwake();
    return res;
  } catch {
    // fetch only rejects on network-level failure (server down, DNS, CORS block, timeout).
    serverWake.markUnreachable();
    throw new Error(
      controller.signal.aborted
        ? "The server took too long to respond. Please try again in a moment."
        : SERVER_UNREACHABLE_MESSAGE
    );
  } finally {
    clearTimeout(timer);
  }
}
