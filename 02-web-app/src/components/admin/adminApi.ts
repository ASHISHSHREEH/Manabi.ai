import { API_BASE } from "@/lib/apiBase";

type UnauthorizedHandler = (status: number) => void;
let onUnauthorized: UnauthorizedHandler | null = null;

export function setAdminUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  onUnauthorized = handler;
}

// Shared fetch helper for admin console calls. Always sends the bearer token (the real
// server-side boundary) and normalizes error bodies to a thrown Error carrying the HTTP
// status, so views can special-case 401/403 (expired/forbidden) consistently.
export async function adminRequest<T>(
  path: string,
  token: string,
  init?: RequestInit & { skipAuthRedirect?: boolean },
): Promise<T> {
  const { skipAuthRedirect, ...fetchInit } = init ?? {};
  const res = await fetch(`${API_BASE}${path}`, {
    ...fetchInit,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(fetchInit.headers ?? {}),
    },
  });
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body?.detail) detail = body.detail;
    } catch {
      /* non-json */
    }
    if (!skipAuthRedirect && (res.status === 401 || res.status === 403)) {
      onUnauthorized?.(res.status);
    }
    const err = new Error(detail) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return (await res.json()) as T;
}
