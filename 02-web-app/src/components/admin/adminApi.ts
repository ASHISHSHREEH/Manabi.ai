import { backendFetch } from "@/lib/apiFetch";

type UnauthorizedHandler = () => void;
let onUnauthorized: UnauthorizedHandler | null = null;

export function setAdminUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  onUnauthorized = handler;
}

// Shared fetch helper for admin console calls. Always sends the bearer token (the real
// server-side boundary) and normalizes error bodies to a thrown Error carrying the HTTP
// status. A 401 (session over) signs the admin out. A 403 does not: it also means "your admin
// role does not permit this action", which belongs in the view that asked.
export async function adminRequest<T>(
  path: string,
  token: string,
  init?: RequestInit & { skipAuthRedirect?: boolean },
): Promise<T> {
  const { skipAuthRedirect, ...fetchInit } = init ?? {};
  const res = await backendFetch(path, {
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
    if (!skipAuthRedirect && res.status === 401) {
      onUnauthorized?.();
    }
    const err = new Error(detail) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return (await res.json()) as T;
}
