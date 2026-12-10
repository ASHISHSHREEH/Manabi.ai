# Overnight work report — Admin console

**Date:** 2026-12-10 (overnight session)
**Scope you gave me:** "Finish the admin, follow the plan step by step, fix anything that breaks, don't crash the laptop, don't ask questions, write a report in the morning."

**Headline:** The admin console is **finished** — every sidebar section is now a real, working feature (no more "Soon" placeholders). Everything is verified green. **No git was run and the dev server was not started** (per your standing "code only" rule). All changes are uncommitted in the working tree for you to review.

---

## ✅ Verification (end of session)
- **Backend:** `pytest` → **86 passed**, 0 failed.
- **Frontend:** `tsc --noEmit` clean · `npm test` → **11/11** · `npm run build` → success.
- I did **not** run `next lint` (it's interactive/unconfigured); `npm run build` runs ESLint + type-checking and passed.
- I ran only bounded test/build commands — no long-running or background processes, nothing that would load the laptop overnight.

---

## What I built tonight (the last 3 `soon` items)

### 1. Feature Control
Admins toggle student-facing features platform-wide, and the toggles are **actually enforced**, not cosmetic.
- Backend: new `platform_flags` table + `services/platform_flags.py` (catalogue of feature + language flags, seeded on boot), admin endpoints `GET/PUT /api/v1/admin/platform-flags`, and a public `GET /api/v1/content/config` the student app reads.
- Admin UI: `FeatureControlView` (toggles for mock exams, flashcards, study calendar, question-bank browser).
- Enforcement in the student app (all default **on**, so nothing changes until you toggle):
  - The hub hides the Timed-Mock entry, flashcard section, calendar, and browse-bank link when disabled.
  - **Mock exams is also enforced server-side**: `POST /attempts` returns 403 when the feature is off (hiding the button alone wouldn't be honest).

### 2. Language Settings
- Admin UI: `LanguageSettingsView` — enable/disable interface languages (EN/JA/NE) and pick the default.
- Enforced: the student `LanguageSwitcher` only offers enabled languages; the public config carries the enabled set + default.
- Guards: you can't disable the default language or the last remaining language.

### 3. Application Logs
- Backend: `app_logs` table + `services/app_logs.py` + a best-effort middleware that records **only 5xx responses and unhandled exceptions** (not routine 401/403/404 client errors). It's capped to 1000 rows and the logging path is wrapped so it can never break a request.
- Admin UI: `AppLogsView` — paginated, newest-first, with a clean "no errors" empty state.

---

## Full admin console status — every section is now live
Overview · Users & Accounts · **Roles & Permissions** · Student Support · Student Activity · Announcements · Page Content · Question Bank · JLPT/JFT Levels · Mock Examinations · General Settings · **Feature Control** · **Language Settings** · Usage Analytics · Learning Analytics · My Security (MFA) · Administrator Audit Logs · **Application Logs** · System Health.

(Bold = finished tonight. I verified all 19 sidebar keys map to a real view — no blank pages.)

---

## Migrations added (this session, not applied to any live DB)
Chain off the previous head `f6a7b8c9d0e1`:
1. `a7b8c9d0e1f2` — announcements + page_content
2. `b8c9d0e1f2a3` — users.admin_role (RBAC tier)
3. `c9d0e1f2a3b4` — admin_roles (editable role catalogue)
4. `d0e1f2a3b4c5` — platform_flags
5. `e1f2a3b4c5d6` — app_logs

All new tables are provisioned on deploy by `create_all` + the boot seed; the `admin_role` **column** is also added by `_ensure_runtime_columns()` for the create_all path. I did **not** run `alembic upgrade` (your `.env` may point at Neon prod). When you deploy, nothing destructive happens — these are additive.

---

## Design decisions & honesty notes
- **Nothing fake.** Every toggle maps to real backend state and is read where it matters. Feature flags default to ON so the student app is unchanged until you deliberately disable something.
- **Feature enforcement depth:** Mock exams is enforced on the backend (attempt start). Flashcards / calendar / question-bank are UI-surface toggles over already-public practice endpoints — disabling them hides the surfaces but doesn't lock the underlying public practice API (that's by design; they're not protected data). Called out so it's not a surprise.
- **Owner stays locked** (from the earlier RBAC work, unchanged): the owner role can't be edited/deleted, owner accounts can't be demoted/revoked, only owners can mint owners, and there's always ≥1 owner — so no permission edit can lock the platform out of admin management.
- **App logs are privacy-safe:** method, path, status, and a truncated error message only — never request bodies, tokens, or secrets.

---

## QA pass — issues I found and fixed
While reviewing my own work I caught and fixed two real problems:
1. **Language regression:** language flags were seeded with Japanese/Nepali defaulting to *off*, which would have made those languages vanish from the student language switcher on existing deployments. Fixed to default **all** complete languages on (admin can disable any non-default).
2. **Nav consistency:** the top nav and mobile bottom bar still showed the Mock and Questions tabs even when those features were disabled (a student could reach them and hit the 403). Both nav bars now respect the feature flags (default on), and the mobile bar sizes its columns dynamically so there's no gap.

Both fixes verified (content tests + frontend build re-run green).

## Things worth a human look (not bugs, judgment calls)
- Whether flashcards/calendar/question-bank should ALSO be enforced server-side (currently UI-only) — easy to add if you want them hard-gated.
- Page Content is still admin-authoring only (no student rendering yet) — that was your earlier choice; the authoring + storage is done whenever you want to wire it in.
- `public/config` is intentionally ungated (the login screen needs it); it exposes only on/off UI switches.

## What I did NOT do
- No `git add/commit/push` and no `git` at all.
- Did not start the dev server (say the word in the morning and I'll start it so you can click through Feature Control, Language Settings, and Application Logs).
- Did not touch the student login/auth flow or official scoring.

## Suggested next steps for you
1. Skim the diff (lots of new admin views + 5 migrations + flag/role/log backend).
2. When ready, commit locally and deploy on your schedule — the migrations are additive and safe.
3. Tell me if you want deeper server-side enforcement on the non-mock features, or the Page Content student rendering.

Everything's tested and stable. Sleep well — nothing is on fire. ☕
