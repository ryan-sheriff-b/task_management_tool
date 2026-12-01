<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# StandupHub – engineering standards

Plan and requirement IDs: `PHASE1_PLAN.md` (source spec v0.4). Always cite requirement IDs (e.g. FR-ITEM-02) in commit messages.

## Stack
Next.js 16 App Router (TypeScript, `src/`), Tailwind 4 + shadcn/ui, Supabase (Postgres + Auth) via `@supabase/ssr`, zod, date-fns + `@date-fns/tz`, vitest. Package manager: pnpm. Hosting: Vercel + Supabase Cloud; local dev: `supabase start` (Docker/OrbStack).

## Rules
- **Security is enforced in Postgres (RLS + triggers).** App code never relies on hiding UI alone. Every new table: `enable row level security` + explicit policies + `revoke all ... from anon`.
- **Never use the service-role client in request code.** `src/lib/supabase/admin.ts` is for scripts/seed only (`import 'server-only'`). Never prefix secrets with `NEXT_PUBLIC_`.
- **No hardcoded secrets, no secrets in logs.** `.env.local` for dev only; `.env.example` lists names only.
- **All mutations go through Server Actions** that validate input with zod, then call Supabase with the user's session. Return `{ ok: false, error }` for expected failures; never leak raw DB errors to the client (log server-side with context, return a generic message).
- **History/audit rows are written by DB triggers only.** Do not insert `item_events` / `audit_log` from app code (except timeline comments).
- **Business maths lives in `src/lib/domain/*`** as pure functions with vitest tests. No DB access there.
- SECURITY DEFINER functions live in the `private` schema (not exposed by the API) with `set search_path = ''` and fully-qualified names.
- Naming: SQL snake_case; TS camelCase; React components PascalCase; files kebab-case.
- Times stored as `timestamptz`/`date`; rendered in the viewer's time zone. Working days = Mon–Fri minus holidays.
- Band colours always paired with a text label.

## Repo context (keep current)
- **Status:** Phase 1 blocks 1–7 are code complete (see the progress log at the end of `PHASE1_PLAN.md`), plus invitations, the dashboard design system, the global Blockers page and the Team Board. **Teams were removed on 1 Dec 2026 (migration 0011):** people are organised by project only; "lead" = project admin (the UI calls the `project_role` value `admin` **"Lead"**; the database value stays `admin`); standups run per project or for everyone (system admins). **Manual allocation % was removed on 2 Dec 2026 (migration 0013):** planned load = a person's task hours (open items, stages 2–7) ÷ their capacity (hours/day × working days − leave − non-project time); the planned limit (`app_settings.planned_allocation_cap`, default 80%) is enforced when assigning or re-estimating tasks, leaving 20% free for ad hoc work. There is no Allocation tab. **Tasks have a Phase (1 Backlog … 7 UAT) and a Status (To do / In progress / Done, migration 0016)**; open = status ≠ done; one-click Start/Done/Reopen via `setItemStatus`. **Standard week is 45 h (9 h/day, migration 0014)**; a system admin can set other hours per person. Not yet done: staging/prod deploy (`docs/DEPLOY.md`), Should items in `PHASE1_PLAN.md` §10.
- **Migrations** (`supabase/migrations/`, forward-only; add a new file, never edit an applied one): 0001 core schema · 0002 access helpers + auth hook · 0003 RLS core · 0004 setup RLS, guards, audit, `user_directory`/`allocation_intervals` · 0005 work items, history, blockers, daily updates, standups · 0006 `availability_inputs` · 0007 sysadmin profile updates · 0008 invitations · 0009 service role may keep historical timestamps · 0010 multi-team standups (superseded by 0011) · 0011 remove teams: `is_team_lead_of`/`is_teammate` now mean project admin / shares a project, standup sessions have `project_id` (null = everyone), projects carry `standup_time`/`timebox_min`/`timezone`, invitations have no team · 0012 weekly allocation grid + planned limit (allocation parts superseded by 0013; `planned_allocation_cap` kept) · 0013 drop allocations (planned load from task hours) · 0014 standard 45 h week (default 9 h/day) · 0015 self-service leave (people log their own leave on My Day; project leave tab and standup time/timebox fields removed from the UI, defaults 10:00 / 15 min kept) · 0016 phases + task status: stages are shown as **Phases** (1 Backlog … 7 UAT; old 8 "Done" retired), each task has `status` todo/in_progress/done (done = completed in its phase, `closed_at` set; triggers own status/closed_at/history; load = phases 2–7 not done) · 0017 system admins may delete standup sessions (RLS delete policy + audit trigger; nobody else can) · 0018 indexes for server-side pagination · 0019 **one hours field**: the app shows only "Estimate (h)"; a trigger keeps `remaining_h` = `estimate_h` on open tasks (0 when done, restored on reopen), estimate is empty or 0.25–999 h. Due dates must be today…+2 years (`dueDateError`). pgTAP suites in `supabase/tests/` – add tests with every policy or trigger change
- **Public RPCs** are SECURITY INVOKER wrappers over a `private` SECURITY DEFINER function that checks the caller. Cross-project data for non-members is masked (numbers + client code only, NFR-08). When adding an RPC, add its type to `database.types.ts` (or run `pnpm db:types`).
- **Code map:** `src/lib/domain/` pure maths (availability, working-days, flags, stages, summary) · `src/lib/data/` server-only reads (`getViewer`/`canEditItem`/`canManageItem` mirror RLS for UX only) · `src/lib/validation/` zod schemas · `src/lib/domain/paging.ts` + `src/lib/data/paging.ts` (`fetchPage`) + `components/dash/pager.tsx`/`PagedDataTable`: server-side pagination, `?page=&size=` (prefixed per table, e.g. `auditPage`), default 10 rows · `src/lib/actions/result.ts` `ActionResult` + `dbFailure` (add new trigger messages to its safe list) · `src/app/(app)/**/actions.ts` Server Actions · `src/components/item-panel` (`?item=<id>` on any page) · Project → Work items has a **Phase board** (`projects/[projectId]/phase-board.tsx`, dnd-kit, MIT): drag cards between phases (saves via `updateItemField`), "+" per phase opens `AddItemSheet` with that phase · `src/components/bucket`, `standup`, `my-day`, `invitations`. Screens: `/my-day`, `/board` (Team Board: everyone, by project, incl. "Not on a project"), `/standup/[id]`, `/blockers`, `/projects/[id]`, `/people/[id]`, `/admin`. There is no Teams tab.
- **UI:** use the design system – tokens in `src/app/globals.css` (`text-ink`/`ink-2`/`ink-3`, `bg-card`, `bg-control`, `border-border`, `good`/`warning`/`critical`), primitives in `src/components/dash/` (Panel, PageHeader, DataTable, StatTile, Pill, StageBadge, AvailabilityBar, EmptyState). Reference page: `/admin/design`. Forms: `ActionForm` + `Field` + `NativeSelect`.
- **Next 16 specifics:** page `params`/`searchParams` are Promises; `proxy.ts` (not middleware); `forbidden()` via `experimental.authInterrupts`; `cacheComponents` is off (pages are per-user dynamic). Do not build JSX inside `try/catch` (lint rule) – await loaders in the `try`, render after. `error.tsx` uses `retry()`.
- **Environment limits:** in cloud sessions Docker/Postgres may be unavailable – say so and list the DB checks the user must run (`pnpm db:reset`, `supabase test db`) instead of claiming they passed.

## Commands
- `pnpm dev` · `pnpm build` · `pnpm lint` · `pnpm test` (vitest)
- `supabase start` · `pnpm db:reset` (re-applies migrations) · `pnpm db:types` (regenerates `src/lib/supabase/database.types.ts`) · `supabase test db` (pgTAP) · `pnpm seed`
- `pnpm smoke` (auth smoke test) · `pnpm screens` (Playwright screenshots of key pages; local Supabase only)
