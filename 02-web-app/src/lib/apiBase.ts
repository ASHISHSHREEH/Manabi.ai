// Single source of truth for the backend origin. Every API module (authApi, practiceApi,
// mockApi) reads from here so dev and prod can never drift apart.
//
// - Dev: `.env.local` sets NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000.
// - Prod: leave it unset to go same-origin ("") behind a reverse proxy / Next rewrites,
//   or set it to the API host (e.g. https://api.example.com).
export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") || "";

// Human-facing hint only (error messages) — never used to build request URLs.
export const API_BASE_HINT = API_BASE || "http://127.0.0.1:8000";
