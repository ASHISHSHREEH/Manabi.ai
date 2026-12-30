import { backendFetch } from "@/lib/apiFetch";
import { loadAuthToken } from "@/lib/storage";

// Student-facing announcement shape — mirrors the backend PublicAnnouncement (answer-free:
// no draft/window/author fields). The backend decides what is live; the client only renders.
export interface PublicAnnouncement {
  id: string;
  title: string;
  body: string;
  level: "info" | "warning" | "success";
  /** Set together when an admin made their own tone; shown instead of `level`. */
  tone_name?: string | null;
  tone_color?: string | null;
  starts_at: string | null;
  updated_at?: string | null;
}

export interface PublicConfig {
  features: Record<string, boolean>;
  languages: string[];
  default_language: string;
}

// Permissive defaults: until the real config loads (or if it fails), every feature is on
// and every language is offered — so the student app never hides things by accident.
export const DEFAULT_PUBLIC_CONFIG: PublicConfig = {
  features: {},
  languages: ["en", "ja", "ne"],
  default_language: "en",
};

/** True unless the backend explicitly disabled this feature. Missing key = enabled. */
export function featureEnabled(cfg: PublicConfig, key: string): boolean {
  return cfg.features[key] !== false;
}

export async function fetchPublicConfig(): Promise<PublicConfig> {
  try {
    const res = await backendFetch("/api/v1/content/config", {
      credentials: "include",
    });
    if (!res.ok) return DEFAULT_PUBLIC_CONFIG;
    return (await res.json()) as PublicConfig;
  } catch {
    return DEFAULT_PUBLIC_CONFIG;
  }
}

/** Active announcements, for signed-in students only (the backend refuses guests). Any non-OK
 *  response resolves to null, so the bell keeps what it already has. */
export async function fetchActiveAnnouncements(): Promise<PublicAnnouncement[] | null> {
  const token = loadAuthToken();
  try {
    const res = await backendFetch("/api/v1/content/announcements", {
      credentials: "include",
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    if (!res.ok) return null;
    return (await res.json()) as PublicAnnouncement[];
  } catch {
    return null;
  }
}
