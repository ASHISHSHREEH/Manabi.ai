# CLAUDE.md — Manabi Prep (JFT / JLPT Exam Prep Platform)

## Product
- **Multi-student product**, not a personal tool. The platform serves many students with accounts and centralized progress.
- Three tiers: content (`01-mistake-bank` CSV, moving toward per-level question bank) → frontend (`02-web-app`, Next.js) → backend (`03-backend`, FastAPI + DB).
- **The backend is authoritative** for mock-exam scoring, answer keys, and (as it lands) accounts and progress. The frontend must never be trusted to compute official scores or hold answer keys.
- Grow infrastructure only when a real requirement appears — see DO NOT BUILD YET.

## Stack
- Next.js 15 (App Router) + TypeScript + Tailwind CSS v4 — `lucide-react` icons + `recharts`
- FastAPI + SQLAlchemy + Alembic backend in `03-backend` (SQLite today; Postgres when real concurrent load justifies it)
- One-way content flow: `../01-mistake-bank/mistakes.csv` -> `npm run sync` (validates every row) -> `data/questions.json` (never edit by hand)
- Frontend keeps `localStorage` (via `src/lib/storage.ts`) + a local mock engine as an **offline fallback**; `src/lib/mockApi.ts` prefers the FastAPI backend and fails over to local.

## Folder Layout
```
02-web-app/
├── scripts/sync-mistakes.mjs       # CSV -> JSON + strict row validation
├── data/questions.json             # Generated — do not edit by hand
└── src/
    ├── types/question.ts           # Question, ProgressMap, AppView types
    ├── lib/                        # Pure tested logic: quiz.ts, analytics.ts, storage.ts (ONLY localStorage file)
    ├── hooks/useStudyState.ts      # State + derived analytics bridge
    ├── components/                 # UI grouped by feature: layout/, hub/, quiz/, stats/, ui/
    └── app/                        # layout.tsx, globals.css, page.tsx
```

## Commands
- `npm run sync` — Validate `mistakes.csv` & regenerate `data/questions.json`
- `npm run dev` / `npm run dev:mobile` — Local dev / LAN phone testing
- `python scripts/build_furigana.py` (in `03-backend`) — Rewrite the furigana file after questions change; read the diff, some readings need fixing by hand
- `npm test` && `npx tsc --noEmit` && `npm run build` — Verify before deploying

## DO NOT BUILD YET (add only when a real requirement appears)
- Postgres / Redis / Celery / microservices — stay on SQLite + a single FastAPI process until concurrent students actually strain it
- Third-party auth providers, payments, or an admin dashboard — build accounts with the simplest server-side session/hashing first
- Native Flutter app — web first

## NEVER BUILD
- Writing exam questions from scratch when real material exists (content must trace to a real source)
- Answer keys or official score computation in the browser — those live on the backend only
