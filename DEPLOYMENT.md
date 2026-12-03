# Deploying Manabi Prep (Vercel frontend + Render backend + Neon Postgres)

The frontend (`02-web-app`) and backend (`03-backend`) deploy as **two separate services**.
Auth and practice have **no offline fallback** anymore, so the live site is blank until the
backend is reachable over HTTPS. This guide gets both live.

```
Browser ──> Vercel (Next.js, 02-web-app) ──HTTPS──> Render (FastAPI, 03-backend) ──> Neon Postgres
                 NEXT_PUBLIC_API_BASE_URL ───────────┘
```

---

## 0. Prerequisites (already done)

- **Neon database**: `03-backend/.env` already has a working `DATABASE_URL`, and it is
  already seeded with 804 questions. Reuse that same URL on Render.
- To re-seed or seed a fresh DB at any time:
  ```powershell
  cd 03-backend
  $env:DATABASE_URL = "postgresql://neondb_owner:PW@ep-xxxx.region.aws.neon.tech/neondb?sslmode=require"
  python scripts/seed_db.py      # idempotent; exits non-zero if it would leave 0 questions
  ```

## 1. Deploy the backend to Render

1. Push this repo to GitHub (the `Manabi.ai` remote is already set).
2. Render → **New → Blueprint** → pick this repo. Render reads `render.yaml` and creates a
   Docker web service named **manabi-api** built from `03-backend/Dockerfile.render`
   (repo-root context, so the question bank is bundled into the image).
3. Set the two secret env vars in the Render dashboard (they are `sync: false`):
   - `DATABASE_URL` = the same Neon URL from `03-backend/.env`
   - `CORS_ORIGINS` = your Vercel origin, e.g. `https://manabi-ai-eta.vercel.app`
   (`COOKIE_SECURE=true` and `COOKIE_SAMESITE=none` are already set by `render.yaml`.)
4. Deploy. When live, confirm:
   - `https://manabi-api.onrender.com/health` → `{"status":"ok","database":"postgresql"}`
   - `https://manabi-api.onrender.com/api/v1/practice/index` → a JSON list (not empty)

   > Render free tier sleeps after inactivity; the first request after idle takes ~30–60s.

## 2. Point the Vercel frontend at it

1. Vercel project → **Settings → General → Root Directory = `02-web-app`**
   (this repo is a monorepo; the Next app is not at the repo root). This is a dashboard
   setting — `vercel.json` cannot set it.
2. **Settings → Environment Variables** → add for Production (and Preview):
   - `NEXT_PUBLIC_API_BASE_URL` = `https://manabi-api.onrender.com`  *(no trailing slash)*
3. **Redeploy** (env vars only take effect on a new build — this is why an existing
   deploy keeps 404-ing).

The backend's CORS already allows `*.vercel.app`, and login returns a Bearer token the
frontend stores in `localStorage`, so sign-in works even if the browser blocks third-party
cookies.

## 3. Verify the live site

- Open the Vercel URL → practice questions load (not 0).
- Register / sign in → no `Request failed (404)`.
- Browser DevTools → Network → a login request goes to
  `https://manabi-api.onrender.com/api/v1/auth/login` and returns `200`/`401` (never `404`).

---

## Alternative: same-origin proxy instead of a cross-origin base

If you'd rather keep requests same-origin (no CORS, first-party cookies), **don't** set
`NEXT_PUBLIC_API_BASE_URL`. Instead set `BACKEND_INTERNAL_URL` on Vercel to the Render URL —
`next.config.ts` then proxies `/api/v1/*` to it server-side. The cross-origin `NEXT_PUBLIC`
route above is simpler and is what this guide recommends; pick one, not both.

## Troubleshooting the 404

| Symptom | Cause | Fix |
|---|---|---|
| `Request failed (404)` on the live site | No `NEXT_PUBLIC_API_BASE_URL`, no reachable backend → request hits a same-origin path Next doesn't serve | Steps 1–2 above, then redeploy |
| `500` locally | Frontend up, backend down | Run `npm run dev:all` (starts both), not `npm run dev` |
| 0 questions on a deployed backend | Seed JSON missing from the image | Handled by `Dockerfile.render` + `QUESTIONS_JSON_PATH`; verify `/api/v1/practice/index` is non-empty |
| CORS error in console | `CORS_ORIGINS` missing your exact Vercel origin | Add it on Render, redeploy |
