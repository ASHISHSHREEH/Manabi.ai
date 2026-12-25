/**
 * Waits for a sleeping backend to wake up. The Render free plan stops the API after about
 * 15 idle minutes and the next visitor has to wait while it boots.
 *
 * Callers await `ensureAwake()` BEFORE sending a request, instead of re-sending requests
 * that failed. The real request therefore goes out once, so a sign-up or an answer can
 * never be recorded twice by a retry.
 *
 * No app imports here, so the logic can be tested with plain Node.
 */
export type ServerStatus = "ok" | "waking" | "offline";

export interface ServerWakeOptions {
  /** One health check. True = the server answered and is healthy. May also reject. */
  probe: () => Promise<boolean>;
  isOnline?: () => boolean;
  now?: () => number;
  /** Skip the check when the server answered this recently (must stay under 15 min). */
  freshMs?: number;
  /** Pause between failed checks. */
  retryMs?: number;
  /** Stop waiting after this long. */
  giveUpMs?: number;
  /** Tell the student only once the wait is noticeable. */
  noticeMs?: number;
}

export const SERVER_UNREACHABLE_MESSAGE =
  "We couldn't reach the server. Check your internet connection, then try again in a minute.";

export function createServerWake({
  probe,
  isOnline = () => true,
  now = Date.now,
  freshMs = 10 * 60_000,
  retryMs = 2_000,
  giveUpMs = 150_000,
  noticeMs = 2_500,
}: ServerWakeOptions) {
  let status: ServerStatus = "ok";
  let lastOkAt: number | null = null;
  let inflight: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  function setStatus(next: ServerStatus) {
    if (next === status) return;
    status = next;
    for (const listener of listeners) listener();
  }

  async function waitUntilAwake(): Promise<void> {
    const startedAt = now();
    let noticeDue = false;
    const showNotice = () => setStatus(isOnline() ? "waking" : "offline");
    const noticeTimer = setTimeout(() => {
      noticeDue = true;
      showNotice();
    }, noticeMs);
    try {
      for (;;) {
        if (await probe().catch(() => false)) {
          lastOkAt = now();
          return;
        }
        if (now() - startedAt >= giveUpMs) throw new Error(SERVER_UNREACHABLE_MESSAGE);
        if (noticeDue) showNotice();
        await new Promise((resolve) => setTimeout(resolve, retryMs));
      }
    } finally {
      clearTimeout(noticeTimer);
      setStatus("ok");
    }
  }

  return {
    /** Resolves once the server answers; rejects with a student-friendly error if it never does. */
    ensureAwake(): Promise<void> {
      if (lastOkAt !== null && now() - lastOkAt < freshMs) return Promise.resolve();
      // Everything that is waiting shares one check.
      inflight ??= waitUntilAwake().finally(() => {
        inflight = null;
      });
      return inflight;
    },
    /** A request got a response, so the server is up. */
    markAwake() {
      lastOkAt = now();
    },
    /** A request failed on the network, so check again before the next one. */
    markUnreachable() {
      lastOkAt = null;
    },
    getStatus: () => status,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
