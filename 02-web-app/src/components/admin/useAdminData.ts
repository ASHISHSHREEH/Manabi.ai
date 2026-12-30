import { useCallback, useEffect, useState } from "react";
import { adminRequest } from "@/components/admin/adminApi";

/**
 * Loads one admin endpoint, and again when the path or refreshKey changes. The last data stays
 * on screen while the next loads, and a slow old answer never replaces a newer one. A null
 * path loads nothing.
 */
export function useAdminData<T>(path: string | null, token: string, refreshKey: unknown = null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(path !== null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (path === null) return;
    let current = true;
    setLoading(true);
    adminRequest<T>(path, token)
      .then((d) => {
        if (!current) return;
        setData(d);
        setError("");
      })
      .catch((e) => {
        if (current) setError(e instanceof Error ? e.message : "Could not load this.");
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [path, token, refreshKey, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { data, error, loading, reload };
}
