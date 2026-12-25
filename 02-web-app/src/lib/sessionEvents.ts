import { AUTH_TOKEN_KEY, loadAuthToken, saveAuthToken } from "@/lib/storage";

type Handler = () => void;
let onExpired: Handler | null = null;

/** Called once when the server rejects the signed-in session (expired or revoked). */
export function setSessionExpiredHandler(handler: Handler | null): void {
  onExpired = handler;
}

/** Report a 401 for a request that was sent with `sentToken`. */
export function reportUnauthorized(sentToken: string | null): void {
  // Guests have no session to lose, and a late 401 for an old token says nothing about
  // the account that has logged in since.
  if (!sentToken || loadAuthToken() !== sentToken) return;
  saveAuthToken(null);
  onExpired?.();
}

/** Tabs share one saved sign-in. Fires when ANOTHER tab logs in, out or switches account. */
export function watchOtherTabs(onChange: (token: string | null) => void): () => void {
  const listener = (e: StorageEvent) => {
    if (e.key === AUTH_TOKEN_KEY && e.newValue !== e.oldValue) onChange(e.newValue);
  };
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
}
