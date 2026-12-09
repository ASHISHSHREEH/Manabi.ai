import { API_BASE } from "@/lib/apiBase";
import { loadAuthToken } from "@/lib/storage";

// Student-facing announcement shape — mirrors the backend PublicAnnouncement (answer-free:
// no draft/window/author fields). The backend decides what is live; the client only renders.
export interface PublicAnnouncement {
  id: string;
  title: string;
  body: string;
  level: "info" | "warning" | "success";
  starts_at: string | null;
}

/**
 * Active announcements for the current viewer. Sends the student's bearer token when they
 * have one (so a signed-in student still sees announcements even if guest access is off),
 * but works for guests too. Any non-OK response (guest access disabled, maintenance, or a
 * transient error) resolves to an empty list so the banner simply renders nothing.
 */
export async function fetchActiveAnnouncements(): Promise<PublicAnnouncement[]> {
  const token = loadAuthToken();
  try {
    const res = await fetch(`${API_BASE}/api/v1/content/announcements`, {
      credentials: "include",
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    if (!res.ok) return [];
    return (await res.json()) as PublicAnnouncement[];
  } catch {
    return [];
  }
}
