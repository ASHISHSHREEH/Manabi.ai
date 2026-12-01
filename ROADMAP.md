# Manabi Prep — Japanese Exam Prep Platform Roadmap

- **Product:** Multi-student JFT/JLPT prep platform (was a personal tool; now building toward student accounts + centralized progress).
- **Exams:** JFT-Basic, JLPT N5–N1
- **Core rule:** One app, many exams. Every question has an `exam` tag (`JFT` / `N2` / `N1` / `N3` / `N4`). More exams = more data, same code.

## Suggested Study Order
1. **JFT-Basic** — A2 level. Take one official sample test first; if you pass easily, you may need almost no prep.
2. **JLPT N2** — Main target.
3. **JLPT N1** — After N2 is passed.
*(If any exam has a real deadline such as a job or visa, prioritize that one first.)*

---

## Workspace Layout

- [ARCHITECTURE.md](ARCHITECTURE.md) — System structure, data flow, and frontend module architecture
- [00-targets/targets.md](00-targets/targets.md) — Phase 0 exam dates, baseline scores, and weakest sections
- [01-mistake-bank/mistakes.csv](01-mistake-bank/mistakes.csv) — Phase 1 mistake spreadsheet (still no app)
- [02-web-app/CLAUDE.md](02-web-app/CLAUDE.md) — Phase 2 blueprint (~40 lines, start only after Gate 1)
- [03-backend/BACKEND-AND-DATABASE.txt](03-backend/BACKEND-AND-DATABASE.txt) — FastAPI mock-exam & scoring API (Phases 5–8 target)
- [weekly-checks/](weekly-checks/) — Sunday check-ins and study-vs-coding hours tracker
- [resources/](resources/) — Sample tests, textbook notes, and study materials

---

## Phase Gates Checklist

### Phase 0 — Set the Target (`00-targets/targets.md`)
- [ ] Pick exam dates / sessions and write them down
- [ ] Take 1 official sample test for JFT-Basic, JLPT N2, and JLPT N1
- [ ] Write down your 3 weakest sections for N2 and N1 (`vocabulary`, `grammar`, `reading`, `listening`)
- **GATE 0:** Exam dates written down + 3 baseline scores recorded

### Phase 1 — Mistake Bank (`01-mistake-bank/mistakes.csv`) *(still no app)*
- [ ] Log every missed question from textbooks or mock tests (use real material, do not invent N1 questions)
- [ ] Write explanations in Japanese, English, or Nepali — whichever helps most
- [ ] Reach 50 entries
- **GATE 1:** 50 entries total, at least 20 of them `N2`

### Phase 2 — Simple Web App (`02-web-app/`) *(only after Gate 1)*
- [ ] Choose exam + section -> answer -> see right/wrong + explanation
- [ ] Save results in `localStorage` (JSON exported from `mistakes.csv`, no backend/login)
- [ ] Mobile-friendly UI for train / spare-time study
- [ ] Deploy on Vercel (free)
- **GATE 2:** Used 5 days/week for 2 weeks *(if not, diagnose why before adding features)*

### Phase 3 — Smart Review *(only after Gate 2)*
- [ ] Simple SM-2 spaced repetition (`wrong -> tomorrow`, `right -> 3d -> 7d -> 14d`)
- [ ] Stats page (accuracy per exam and per section)
- [ ] Timed mock mode
- [ ] JSON progress backup (export/import)
- **GATE 3:** Accuracy improves on your weakest section

### Phase 4 — Extras *(pick ONE at a time, only if it helps study)*
- [ ] Listening questions with audio files
- [ ] Kanji / vocabulary flashcard mode
- [ ] AI explanation button (Claude API)
- [ ] Pronunciation practice (link to pronunciation research)

---

> **Phases 0–4 built the single-user study app. Phases 5–8 turn it into a multi-student product.** Do them in order — each gate protects the next. Payments and the AI Tutor come *after* Phase 8, not before.

### Phase 5 — Accounts & Authentication (`03-backend`) *(first product milestone)*
- [ ] Email/username + password sign-up and login
- [ ] Hash passwords (never store plaintext); server-side sessions or tokens
- [ ] Replace the seeded single `student-default` user with real accounts
- [ ] Frontend login/logout UI; attach the session to API calls in `mockApi.ts`
- **GATE 5:** Two different accounts can log in and each sees only its own blank slate

### Phase 6 — Per-Student Data Ownership *(only after Gate 5)*
- [ ] Scope every attempt, result, progress, and mistake row to a `user_id`
- [ ] Authorize every private endpoint: reject access to another student's records
- [ ] Prevent re-submitting or mutating a finalized attempt
- [ ] Backend tests: student A cannot read or change student B's data
- **GATE 6:** Ownership tests pass; no private record is reachable cross-account

### Phase 7 — Deploy Backend + Real Database *(only after Gate 6)*
- [ ] Host the FastAPI process on a real server (not just localhost)
- [ ] Switch to PostgreSQL via `DATABASE_URL`; run Alembic migrations on deploy
- [ ] Point the frontend `NEXT_PUBLIC_API_BASE_URL` at the deployed API over HTTPS
- [ ] Replace local-only mock history with server records; keep `localStorage` as offline cache only
- **GATE 7:** A student on the live site takes a mock exam graded by the deployed backend, and their history persists across devices

### Phase 8 — Data Protection & Hardening *(only after Gate 7)*
- [ ] Automated database backups + a tested restore
- [ ] Keep secrets/DB credentials in env vars; never commit a real `.env`
- [ ] Rate-limit auth and submission endpoints
- [ ] Never log passwords, tokens, or secrets
- **GATE 8:** Backup restore verified; secrets audited out of the repo and logs

---

## Do Not Build Yet (add only when a real requirement appears)
- Postgres / Redis / Celery / microservices — SQLite + one FastAPI process until concurrent students strain it
- Third-party auth providers or payments — simplest server-side sessions first
- Admin dashboard, native Flutter app

## Never Build
- Writing questions from scratch when real material exists
- Answer keys or official score computation in the browser — backend only

## Stop / Pause Rules
- **Coding hours > Study hours two weeks in a row** -> Stop coding and use the spreadsheet or Anki instead.
- **Not using your own app for 2 weeks** -> It isn't helping; go back to books/Anki without guilt.
- **Passing the exam is the goal. Finishing the app is not.**
