# CLAUDE.md — Manabi Prep Frontend (02-web-app)

> Frontend tier of the **Manabi Prep** multi-student platform. Backend lives in `../03-backend`; see root `CLAUDE.md` for product-level rules.

## Stack
- Next.js 15 (App Router) + TypeScript + Tailwind CSS v4
- `lucide-react` icons + `recharts` 7-day activity chart
- One-way content flow: `../01-mistake-bank/mistakes.csv` -> `npm run sync` (validates every row) -> `data/questions.json` (never edit by hand)
- `localStorage` (via `src/lib/storage.ts`) holds local/offline UI state; `src/lib/mockApi.ts` prefers the FastAPI backend and fails over to the local engine. Deploy on Vercel.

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
- `npm test` && `npx tsc --noEmit` && `npm run build` — Verify before deploying

## DO NOT BUILD IN THE FRONTEND
- Official score computation or answer keys — those belong to `03-backend`; the client only renders what the backend returns
- A second data store — talk to the backend via `mockApi.ts`; `localStorage` is for offline fallback and non-authoritative UI state only
- Writing questions from scratch when real material exists
