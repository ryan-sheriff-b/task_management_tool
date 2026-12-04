# StandupHub – Phase 1 Implementation Plan (Next.js + Supabase)

Source: *Daily Standup & Task Management Dashboard – Requirements Specification v0.4* (30 Nov 2026).
Scope: every **M** requirement in Phase 1. **S** items are listed at the end as the follow-on queue.
Status: **Plan for review – no code written yet.**

---

## 0. Stack changes against the spec

The spec suggests Next.js + Prisma + NextAuth + RDS. With Supabase, three of those change. The reasons:

| Spec suggestion | Plan | Why |
|---|---|---|
| Prisma ORM | **Supabase SQL migrations + `supabase gen types` + `@supabase/supabase-js`** | Prisma connects as the DB owner and **bypasses Row Level Security**. NFR-02 (project-scoped access on every call) is enforced most reliably by RLS on the user's JWT. Queries stay parameterised (NFR-05). |
| NextAuth / Auth.js | **Supabase Auth** (Google + Azure/Entra OIDC providers) via `@supabase/ssr` | One identity in the DB: `auth.uid()` is available inside RLS policies and triggers, so the item history records the actor automatically. |
| RDS PostgreSQL | **Supabase Postgres** | See decision D1 (hosting). |
| Next.js, TypeScript, Tailwind, shadcn/ui | Kept | Next.js App Router, Server Components and Server Actions. |

Other libraries: `zod` (input validation), `date-fns` + `date-fns-tz` (working days and time zones), `vitest` (domain unit tests), pgTAP via `supabase test db` (RLS tests). All MIT or Apache-2.0. Confirm versions at build time. Next.js 16 renamed `middleware.ts` to `proxy.ts`, so use whichever the installed version expects.

---

## 1. Architecture

```
Browser ──HTTPS──▶ Next.js (one container)
                    ├─ Server Components  → read via supabase server client (user JWT → RLS)
                    ├─ Server Actions     → zod-validate → supabase (user JWT → RLS + triggers)
                    ├─ proxy/middleware   → refresh session, redirect unauthenticated
                    └─ lib/domain/*       → pure TS: availability, working days, flags, summary
                                    │
                                    ▼
                    Supabase: Postgres (RLS, triggers, SECURITY DEFINER RPCs) + Auth (Google/Entra)
```

Rules:
1. **The browser never writes directly.** All mutations go through Server Actions. The anon key is only used for the auth session. RLS is still the final gate, so a bug in an action cannot leak or change another project's data.
2. **The service-role key is used only by the seed script and admin tooling.** It is never imported into app code. A lint rule or grep check in CI enforces this.
3. **Business maths lives in `lib/domain` as pure functions** with unit tests, so the 8.2 worked example is checked exactly.
4. **Audit and history are written by DB triggers**, not by app code, so no code path can skip them (FR-ITEM-03, FR-HIST-04, NFR-06).

---

## 2. Repository layout

New folder `standuphub/` inside this directory. The existing static dashboard stays as it is.

```
standuphub/
  AGENTS.md                     # engineering standards (naming, errors, logging, tests, no secrets)
  supabase/
    config.toml
    migrations/
      0001_core.sql             # enums, tables
      0002_helpers.sql          # access helper functions
      0003_rls.sql              # policies
      0004_triggers.sql         # stage_since, item_events, is_blocked, audit_log
      0005_rpcs.sql             # availability inputs, team board
    seed.sql                    # 8 stages, demo users/projects incl. 8.2 worked example
    tests/rls.test.sql          # pgTAP: 403/visibility/read-only teammate
  src/
    app/
      (auth)/login/page.tsx
      auth/callback/route.ts
      (app)/layout.tsx          # nav, session guard
      (app)/my-day/             # S1
      (app)/people/[userId]/    # teammate bucket (read-only)
      (app)/teams/[teamId]/     # S2 Team Board (?lead=)
      (app)/teams/[teamId]/standup/[sessionId]/   # S3
      (app)/projects/           # list
      (app)/projects/[projectId]/                 # S4 (tabs: items, members, leave, stages)
      (app)/admin/              # users, roles, teams, audit log
    components/
      ui/                       # shadcn
      item-panel/               # side sheet: details + history timeline (?item=<id>)
      bucket/                   # grouped-by-stage list, flags, one-click stage/hours
      availability-bar.tsx
      standup/                  # member card, timer, attendance, parking lot
    lib/
      supabase/{server,client,admin}.ts
      domain/
        stages.ts               # 8 stages, which count toward load
        working-days.ts         # Mon–Fri, holidays hook, days-in-stage, blocker age
        availability.ts         # §8.1 formula, bands
        flags.ts                # overdue, stale, no-estimate, blocked
        summary.ts              # standup plain-text summary
        *.test.ts
      data/                     # server-only query functions
      auth/guards.ts            # requireUser, requireRole helpers (UX only; RLS enforces)
    proxy.ts | middleware.ts
  .env.example                  # names only, no values
```

---

## 3. Data model (Postgres)

Enums: `sdlc_stage` (stored as smallint 1–8 + `stages` lookup table), `item_type` (story, bug, task, support), `global_role` (user, system_admin), `project_role` (admin, member), `daily_status` (on_track, at_risk, blocked, on_leave), `event_type`, `blocker_category`, `np_category` (training, pre_sales, internal_meeting, interview, other).

| Table | Columns (main ones) | Notes |
|---|---|---|
| `profiles` | id (= auth.users.id), name, email, global_role, hours_per_day (8), location, timezone | Created by an `auth.users` insert trigger |
| `projects` | id, name, client_code, default_estimate_h (4), stale_days (3), rocketlane_project_id (null, P2) | |
| `project_members` | project_id, user_id, project_role | Who can see the project. PMs are `admin`. |
| `allocations` | id, user_id, project_id, percent, from_date, to_date | Over 100% on any day is flagged (view) |
| `teams` | id, name, standup_time, timebox_min (15), timezone | |
| `team_leads` | team_id, user_id | Several leads per team |
| `team_members` | team_id, user_id, lead_id | FR-TEAM-06: one lead per member |
| `leave` | user_id, date, portion (0.5 / 1) | No reason column (NFR-07) |
| `non_project_time` | id, user_id, date *or* weekday, category, hours | CHECK: exactly one of date/weekday |
| `holidays` | location, date, name | Table created now, data loading is S |
| `stages` | id 1–8, name, counts_in_load | Seeded |
| `work_items` | id, key (PROJ-123), project_id, title, type, assignee_id, stage, stage_since, estimate_h, remaining_h, due_date, external_ref, is_blocked, closed_at, rocketlane_task_id, last_synced_at, created_by, created_at | No delete. Close = stage 8 |
| `item_events` | id, work_item_id, event_type, actor_id, at, before jsonb, after jsonb, comment | Append-only |
| `daily_updates` | user_id, date, yesterday, today_item_ids uuid[], blockers_text, status | unique (user_id, date) |
| `blockers` | id, work_item_id, raised_by, owner_id, category, description, raised_at, resolved_at, note | |
| `standup_sessions` | id, team_id, lead_id (null = all leads), date, started_at, ended_at, attendance jsonb, per_person_secs jsonb, parking_lot jsonb, summary | |
| `audit_log` | id, actor_id, action, entity, entity_id, at, detail jsonb | Read: system admin only |

Indexes: `work_items(assignee_id) where stage < 8`, `work_items(project_id, stage)`, `item_events(work_item_id, at desc)`, `daily_updates(date)`, `blockers(work_item_id) where resolved_at is null`.

---

## 4. Security: RLS and triggers

### 4.1 Helper functions
All are `SECURITY DEFINER`, `STABLE`, with `search_path` fixed.

- `is_sysadmin()`
- `is_project_member(pid)` / `is_project_admin(pid)`
- `is_team_lead_of(uid)`: the caller is in `team_leads` for a team that contains `uid`
- `is_teammate(uid)`: the caller and `uid` share a team
- `can_edit_item(item)`: `assignee_id = auth.uid()` OR (`is_project_member(project_id)` AND `is_team_lead_of(assignee_id)`) OR `is_project_admin(project_id)` OR `is_sysadmin()`

### 4.2 Policy matrix (key tables)

| Table | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| projects | member or sysadmin | sysadmin | project admin, sysadmin | – |
| project_members / allocations | member of the project | project admin, sysadmin | project admin, sysadmin; allocations also team lead of the user | project admin |
| work_items | `is_project_member(project_id)` or sysadmin | project admin, sysadmin | `can_edit_item` | **none** |
| item_events | can see the item | triggers only, plus `comment` rows from `can_edit_item` | **revoked** | **revoked** |
| daily_updates | self, teammates, team lead, PM of a shared project | self | self (same day) | – |
| blockers | can see the item | can see the item (FR-BLK-01) | owner, raiser, lead, project admin | – |
| leave / non_project_time | self, teammates, lead, PM | self (non-project time); lead or PM (leave) | same as insert | same as insert |
| standup_sessions | team members | team lead, PM | lead who started it | – |
| audit_log | sysadmin | triggers only | revoked | revoked |

A BEFORE UPDATE guard on `work_items` stops an assignee who is not a lead or admin from changing `assignee_id` or `project_id`. Developers update stage, remaining, estimate and due date. Reassignment belongs to leads and PMs.

### 4.3 Triggers
1. `work_items` BEFORE UPDATE: if `stage` changed, set `stage_since = now()`. Run the guard from 4.2.
2. `work_items` AFTER INSERT/UPDATE: write one `item_events` row per changed field group (created, stage_changed, assignee_changed, estimate_changed, remaining_changed, due_changed) with `actor_id = auth.uid()` and before/after JSON.
3. `blockers` AFTER INSERT/UPDATE: set or clear `work_items.is_blocked` and write blocker_raised / blocker_resolved events.
4. `daily_updates` AFTER INSERT/UPDATE: write a `picked_today` event for each newly picked item.
5. `allocations`, `leave`, `profiles.global_role`, `project_members`: write `audit_log` rows. Sign-ins are logged from the auth callback route through a SECURITY DEFINER RPC.

### 4.4 Cross-project availability without leaking data
A teammate's or lead's view needs a developer's **total** load, including projects the viewer is not in. Item rows stay hidden. The SECURITY DEFINER RPC `availability_inputs(user_ids, from, to)` returns aggregates only:
`user_id, project_id, project_label, alloc_percent_by_day, remaining_hours_in_period, leave_days, non_project_hours`.
`project_label` is the project name if the caller is a member, otherwise the masked `client_code` (NFR-08). The RPC first checks that the caller may view each requested user (self, teammate, lead or PM).

### 4.5 Other controls
- **SSO only (NFR-01, NFR-13):** turn off email/password in Supabase Auth. Enable Google (`hd` = company domain) and Azure. A `before_user_created` auth hook rejects emails outside the company domain.
- **CSRF:** Server Actions check the Origin header. Cookies are `SameSite=Lax`, `Secure`, `HttpOnly`.
- **Secure headers** in `next.config`: CSP, HSTS, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy.
- **Secrets (NFR-03, per D1):** `.env.local` for development only. Staging and production use Vercel encrypted environment variables. The service-role key is server-only (never `NEXT_PUBLIC_`). `.env.example` lists names only.
- **CI:** `pnpm audit --prod`, typecheck, lint, vitest, `supabase test db`.

---

## 5. Domain logic (`lib/domain`, pure and unit-tested)

| Module | Function | Rules |
|---|---|---|
| working-days | `workingDaysBetween(a, b, holidays)`, `daysInStage(stageSince, today)` | Mon–Fri. Holidays are an injected list, empty until FR-TEAM-04. Dates are computed in the team time zone and shown in the viewer's time zone. |
| availability | `capacity(user, project, days)` | Σ_d [H·(1−leave_d)·(1−holiday_d) − NP_d] · alloc_d |
| | `effectiveRemaining(item, project)` | remaining → estimate → project default (4 h), and flags `estimate_missing` |
| | `load(items, period)` | Items in stages 2–7 due in the period. Items with no due date, and overdue open items, count in the current week. |
| | `free`, `utilisation`, `band(pct)` | Free < 80, Optimal 80–100, Stretched 100–110, Over > 110. Bands use the unrounded value; the display rounds half up. |
| flags | `flagsFor(item, project, today)` | overdue (due < today and stage < 8), stale (days in stage > stale_days), no_estimate, blocked |
| summary | `standupSummary(session, cards)` | Plain text: attendance, per-member status, Today items, blockers, overruns, parking lot, lead tag |

**Required tests (acceptance §11.4):**
- The 8.2 example: capacity 32, load 30, 94% Optimal, PAY 19.2 / 22 = 115% Over, RTL 12.8 / 8 = 63% Free, free 2 h.
- Adding 2 h of non-project time brings capacity to 30.
- Half-day leave halves that day's capacity.
- Blocker age across a weekend: raised Friday, checked Monday = 1 working day.
- Stale after 3 working days.

---

## 6. Screens and how they map to requirements

| Screen | Route | Contents | Requirements |
|---|---|---|---|
| S1 My Day | `/my-day` | Update form (Yesterday text, Today picker from bucket, Blockers, status), my bucket grouped by stage with one-click stage and remaining-hours controls, availability bar for today and this week, my open blockers | FR-UPD-01/03, FR-ITEM-02, FR-BKT-01..04, FR-AVL-01/02, FR-BLK-01 |
| Teammate bucket | `/people/[id]` | Same bucket, read-only (edit controls hidden; RLS refuses edits) | FR-BKT-05 |
| S2 Team Board | `/teams/[id]?lead=` | Submission tracker, members sorted by free hours this week with bars, open blockers with age (red after 1 day), stale and overdue items, lead filter, Start standup | FR-UPD-04, FR-AVL-03, FR-BLK-02, FR-STD-07 |
| S3 Standup Mode | `/teams/[id]/standup/[sid]` | One member card at a time with Prev/Next; total and per-person timers (red with an "Over time" label when over); attendance toggle; add blocker or parking-lot note; End → summary + Copy | FR-STD-01..05, 07 |
| S4 Project | `/projects/[id]` | Settings, members and allocation % (over 100% flagged), leave, item list with add/edit/close, stage counts and hours per stage | FR-ITEM-01, FR-SDLC-05, FR-TEAM-02/03 |
| Item panel | `?item=<id>` on any page | Fields plus a history timeline, newest first: who, when, before → after | FR-HIST-01/02/04 |
| Admin | `/admin` | Users and roles, teams, leads, member→lead assignment, non-project time, audit log | FR-TEAM-01/05/06, NFR-06 |

UI rules: large-font layout for screen sharing (a "present" class on Standup Mode), every band colour paired with a text label, and shadcn `Sheet` for the item panel.

**Performance (NFR-09):** Team Board and Standup Mode load through one RPC (`team_board(team_id, lead_id, week_start)`) plus one `availability_inputs` call, rendered on the server. Target ≤ 2 s at P95 for 25 members, checked with seed data at 25 members and 500 items.

---

## 7. Build sequence (about 8–10 h)

Each block ends with its human check from spec §11.1 before the next block starts. Every diff is reviewed before it is accepted.

| # | Block | Time | Deliverables | Check |
|---|---|---|---|---|
| 0 | Prerequisites (outside the 8 h) | – | Docker or OrbStack (for local Supabase), Supabase CLI, Google/Entra app registrations, company domain value, AWS Secrets Manager entries | `supabase start` runs |
| 1 | Foundation | 1.0 h | `create-next-app` (TS, Tailwind, App Router), shadcn init, `@supabase/ssr` clients, migrations 0001–0002, auth callback, SSO login, session proxy, domain hook, generated types | Sign-in works; a non-member gets no rows or a 403 on another project's page |
| 2 | Security layer + setup screens | 1.25 h | Migration 0003 (RLS), pgTAP tests; CRUD for projects, members, allocations, teams, leads, leave | RLS tests pass; allocation > 100% flagged; leave halves capacity |
| 3 | Work items + history | 1.25 h | Migration 0004 (triggers), item CRUD, one-click stage and hours, 8 stages seeded, non-project time entry, item panel with timeline | Every change writes an event; events cannot be updated or deleted; stale flag after 3 working days |
| 4 | Core logic | 1.25 h | `lib/domain/*` + vitest, migration 0005 RPCs | The 8.2 example reproduces exactly; NP 2 h gives capacity 30 |
| 5 | Main screens | 1.75 h | My Day, Team Board, Standup Mode (timer, lead filter), project stage counts, read-only teammate view | Mock standup with 6 seed members in under 15 min |
| 6 | Blockers + summary | 0.75 h | Blocker raise/resolve with ageing, standup summary + copy, session persistence | Blocker age is correct across a weekend |
| 7 | Harden + ship | 0.75 h | Secure headers, `pnpm audit`, audit-log check, README, Vercel project + Supabase Cloud project, staging deploy | Security checklist; staging SSO works; no secrets in the bundle (grep build output) |

**Seed data:** 3 projects (PAY, RTL, plus one the test developer is *not* in), 1 team, 2 leads, 6 developers, about 40 items spread across stages, one developer set up exactly as in 8.2 (60/40, 1 leave day), one stale item, one blocker raised last Friday.

---

## 8. Acceptance mapping (spec §11.4)

| Criterion | Verified by |
|---|---|
| PM creates project, members, allocations, items | Manual run in block 2/3 |
| Bucket across projects, grouped by stage, days in stage | Block 5 screen + seed |
| Teammate view read-only; edits refused | pgTAP (`update work_items` as teammate affects 0 rows / errors) + hidden controls |
| Timeline: created, stage changes with before/after/actor, blockers, in order | Trigger tests in pgTAP |
| 8.2 numbers and NP 2 h → 30 h | vitest |
| Standup Mode, 6 people, summary copied | Manual mock standup |
| Cannot see another project's items | pgTAP |
| No secrets in code, logs or browser | CI grep + bundle scan + Secrets Manager in staging |

---

## 9. Decisions (confirmed 30 Nov 2026)

| # | Question | Decision |
|---|---|---|
| D1 | Hosting | **Next.js on Vercel + Supabase.** Local development uses the Supabase CLI (Docker). Staging and production use a Supabase Cloud project. This **replaces NFR-13 (AWS single-tenant)**, which needs IT Security sign-off. Secrets live in Vercel environment variables (encrypted) instead of AWS Secrets Manager (NFR-03). Network restriction comes from SSO limited to the company domain, plus Vercel Deployment Protection / a firewall IP allow-list where the plan supports it. |
| D2 | Tooling | Install the Supabase CLI and a Docker runtime (OrbStack) with Homebrew. |
| D3 | Lead visibility | Project scope wins. A lead sees a member's hours on projects the lead is not in only as masked aggregates. |
| D4 | Availability meaning | Availability tells the lead **how much more work can be allocated to a member**. Week view = §8.1 (capacity from allocation % minus remaining hours of allocated items in stages 2–7). Today view = today's capacity minus remaining hours of the items the member picked as "Today" (falls back to items due today or overdue if there is no update yet). Team Board sorts by free hours this week so the lead can allocate new work (Workflow C). |
| D5 | Sysadmin access | Can read all items (to create projects and load items); reads audited. |
| D6 | Location | `standuphub/` folder; git repo initialised here. |

Still open in the spec (the build does not wait on these): Rocketlane fields and sync time (Phase 2), the final list of non-project categories (stored as an enum that is easy to extend), and the "80%" interpretation (assumed to be the lower edge of the Optimal band only).

---

## 10. Follow-on queue (Should items, in order)

1. FR-ITEM-04 CSV import (column mapping, dedupe on external_ref; 1,000 rows in ≤ 60 s using a batched insert RPC)
2. FR-HIST-03 time-in-stage summary strip; FR-SDLC-06 cycle time
3. FR-HIST-05 timeline comments (schema already supports them)
4. FR-UPD-02 Yesterday pre-filled from stage changes
5. FR-AVL-04 per-project breakdown on the member card (the data is already returned by the RPC)
6. FR-TEAM-04 holiday lists
7. NFR-11 backup and restore drill; NFR-12 VAPT
8. Phase 2: Rocketlane sync (plan: `docs/RL_APP_PLAN.md`, FR-RL-01..07), Slack/Teams reminders and summaries, blocker escalation

---

## 11. Progress log

**Block 1 – Foundation: done (30 Nov 2026), not yet committed.**
- Next.js 16.4 + Tailwind 4 + shadcn (base-nova preset); `src/proxy.ts` session gate; Supabase SSR clients; SSO login (Google/Microsoft buttons, providers disabled until app registrations exist) + dev-only magic link via Mailpit; `/auth/callback` logs `sign_in` to audit_log.
- Migrations: core schema (all 18 tables, RLS on everywhere, anon revoked incl. default privileges), `private` helper functions, profile auto-create trigger, company-domain `before_user_created` hook, RLS for profiles/projects/project_members.
- Deviation: `cacheComponents` disabled – every page is per-user dynamic, and streaming inside Suspense made `forbidden()` return HTTP 200 instead of 403.
- Verified: `supabase test db` 19/19 pgTAP pass; `pnpm smoke` 10/10 (signed-out redirect, project scoping, 403 on other project and /admin, real magic-link callback, sign-in audit row, foreign-domain sign-up refused); lint, tsc, build pass; service-role key absent from client bundle.
- Next: Block 2 – RLS for remaining tables + setup screens (projects, members, allocations, teams/leads, leave).
- 30 Nov 2026: Microsoft/Entra sign-in removed at user request – **Google Workspace only** (domain `makoitlab.com`, set via `ALLOWED_EMAIL_DOMAINS`). Login page shows a provider only when Supabase reports it enabled.

**Block 2 – Security layer + setup screens: code complete (30 Nov 2026), DB tests not yet run.**
- Migration `20261130000004_rls_setup.sql`: RLS for teams, team_leads, team_members, allocations, leave, non_project_time, holidays, audit_log (select: sysadmin). Guards: leads may only change `lead_id` on team_members and percent/dates on allocations; an allocation needs a project membership. Composite FKs: a member's lead must lead the same team (FR-TEAM-06); removing a project member cascades to their allocations. `is_teammate` widened so leads count as teammates. Audit triggers on allocations, leave, project_members, team_leads, team_members and `profiles.global_role` (role only, no other profile data).
- RPCs: `user_directory()` (only for project admins, leads, sysadmins) and `allocation_intervals(user_ids)` (percent + dates across all projects, no project ids – NFR-08), each a public SECURITY INVOKER wrapper over a `private` SECURITY DEFINER function.
- Screens: `/projects` (new project, sysadmin), `/projects/[id]` (settings, members, allocations with over-100% flag across all projects, leave with capacity that day), `/teams` + `/teams/[id]` (settings, leads, members with lead assignment), `/admin` (users and roles, latest 50 audit rows).
- Domain: `allocation.ts` (`findOverAllocations`), `availability.ts` (`dayCapacity`, `capacityForDays` – full availability in block 4), `dates.ts`. Validation schemas in `src/lib/validation/setup.ts`.
- Seed: Delivery team (lead1, lead2; dev1–3 → lead1, dev4–6 → lead2), allocations from Monday this week (dev1 = PAY 60 / RTL 40 as in 8.2; dev2 = 110% on purpose), dev1 1 leave day, dev3 half day.
- Verified in the cloud session: vitest 22/22 (over-allocation, half-day leave halves capacity, 8.2 capacity 32 → 30 with 2 h NP), lint, typecheck, `next build`, no service-role key in the client bundle. **Not run (no Docker there): `supabase db reset`, `supabase test db` (new file `rls_setup.test.sql`, 40 assertions), `pnpm db:types`, `pnpm seed`, manual click-through.**
- Known gaps: leads can manage leave only through RLS/API so far (the UI form is on the project page, PM/sysadmin only); no UI for non-project time yet (block 4/5); `database.types.ts` was hand-edited for the two RPCs – regenerate with `pnpm db:types`.


**Blocks 3–7: code complete (30 Nov 2026), database tests and deploy not yet run.**
- Block 3 – migration `20261130000005_items_history.sql`: work_items RLS (no delete; close = stage 8), key `PROJ-n` from `projects.item_seq`, guard (assignee changes stage/hours/estimate/due only; leads/PMs reassign and rename; project cannot change; `key`, `is_blocked`, Rocketlane fields are system-managed), `stage_since`/`closed_at` bookkeeping, one `item_events` row per changed field group; `item_events` append-only, direct inserts limited to comments by editors; blockers keep `is_blocked` in step and write raise/resolve events (no reopen); daily updates are self-only for today in the user's time zone, today picks filtered to own open items, `picked_today` events; standup sessions (lead starts, starter updates, ended sessions frozen except summary). Screens: project items with add form, stage counts with hours per stage, item panel (`?item=<id>`) with full edit for leads/PMs, quick stage/hours for assignees, blockers, comments and history timeline; non-project time on My Day.
- Block 4 – migration `20261130000006_availability_rpc.sql` (`availability_inputs`, masked aggregates). Domain: `stages`, `working-days`, `availability` (period and today views, per-project bands), `flags`, `summary`. The 8.2 example reproduces exactly; NP 2 h → 30 h.
- Block 5 – My Day, read-only teammate view `/people/[id]`, Team Board `/teams/[id]/board?lead=` (submission tracker, members sorted by free hours, blockers with age, stale/overdue), Standup Mode.
- Block 6 – blockers raise/resolve with working-day ageing (Friday → Monday = 1), standup progress persisted while running, summary generated, saved and copyable.
- Block 7 – secure headers were already in `next.config.ts`; CI workflow (`.github/workflows/ci.yml`: audit, lint, typecheck, vitest, build, admin-import and bundle secret scans, pgTAP on a local Supabase), README, `docs/DEPLOY.md` (staging runbook and release checklist). `pnpm audit --prod`: no known vulnerabilities.
- Seed: ~40 items across stages, dev1 = 8.2 load (PAY 22 h, RTL 8 h), one stale item, one overdue item without estimate, one blocker raised last Friday.
- **Not done in the cloud session (no Docker/DB, no cloud credentials): `supabase db reset`, `supabase test db` (3 suites), `pnpm db:types` (types for the 3 RPCs were hand-added), `pnpm seed`, a manual click-through and mock standup, and the Vercel + Supabase Cloud staging deploy (needs company accounts and IT Security sign-off for D1).**
- Not built (Should items / later): CSV import, time-in-stage strip, holiday loading, D5 audit of sysadmin reads, per-member lead filter for leave entry by leads in the UI.

**Teams removed (1 Dec 2026), at the product owner's request.** Admins invite people and assign them to projects and tasks; the Team Board shows everyone (people on projects, and people not on a project yet). Migration `20261201000011_remove_teams.sql`:
- Drops `teams`, `team_leads`, `team_members` and their helpers. `private.is_team_lead_of(uid)` now means "the caller is a project admin of a project uid is in"; `private.is_teammate(uid)` means "shares a project". Every existing policy (allocations, leave, non-project time, daily updates, item edits, profiles) therefore follows project membership without being rewritten.
- Standup sessions: `project_id` (null = everyone, system admins only); existing team-based sessions are deleted. Projects gain `standup_time`, `timebox_min`, `timezone` (Settings tab).
- Invitations: no team or lead; system admins may invite someone with no project yet (`create_invitation(p_email, p_name, p_global_role, p_projects)`).
- App: Teams tab and pages removed; Team Board at `/board`; Blockers page groups by project; seeds organised by project (RLJ seed adds a person with no project and two pending invitations).
- **Data loss on deploy:** teams, team memberships and past standup sessions are deleted in every database the migration runs on. Run `pnpm db:reset`, `supabase test db` and `pnpm seed` locally before `supabase db push --remote`.


**Allocations replaced by task-based planning (2 Dec 2026).**
- Manual allocation % is gone: no Allocation tab, no allocation forms on the project page, no `allocations` table (migration 0013 drops it; 0012's weekly grid is superseded, its `app_settings.planned_allocation_cap` stays).
- Planned load = a person's task hours (effective remaining hours of open items in stages 2–7) ÷ their capacity (hours/day × working days − leave − non-project time). The planned limit (default 80%) is enforced when assigning or re-estimating tasks, so 20% stays free for ad hoc work.
- Project page: the Members tab is "Members"; the Work items side panel shows "Planned hours by member".
- Seeds no longer write allocations; dev1 still reproduces the 8.2 load from task hours (PAY 22 h + RTL 8 h, 1 leave day).
- Not run here (no database): `pnpm db:reset`, `supabase test db`, `pnpm seed`, `pnpm seed:rlj`.

**Functional re-check fixes (3 Dec 2026).**
- Migration `20261203000020_item_access_project_scoped.sql`: a member of project A who is Lead of project B could edit and manage A's items assigned to someone also in B (cross-project `is_team_lead_of` inside `can_edit_item`/`can_manage_item`). Both helpers now follow the item's own project only, matching `canEditItem`/`canManageItem`. pgTAP: `item_access_project_scoped.test.sql`.
- Team Board: Leads were given the company directory, so people from other projects showed as "Not on a project", "Not submitted" and "—", and their person page was forbidden. The board now lists the profiles RLS lets the viewer see; "Not on a project" is offered only when it can contain someone.
- Not run here (no database): `pnpm db:reset`, `supabase test db`.

**Missing items from the re-check (3 Dec 2026), as decided by the product owner.**
- Hours per person: not built by design. Everyone works 9 h/day (45 h/week); migration `20261203000021_fixed_standard_day.sql` resets any other value and pins it with a CHECK. Seed dev1 now has 36 h capacity this week (the 32 h spec 8.2 example stays in vitest).
- Phase board shows every task: open tasks first, then completed ones (most recent 500) with Done date and Reopen; Open / All switch; ‹ › on each open card move it one phase back or forward (same checks as drag and drop). Column "Done" = completed tasks in that phase.
- My Day: "My availability · today" panel (plan S1, D4) – Today picks, or tasks due today/overdue until the update is posted.
- Removing a project member: "Are you sure?" dialog with their open-task count; migration `20261203000022_unassign_on_member_removal.sql` unassigns their open tasks in that project (history records the actor; done tasks keep their assignee). pgTAP: `fixed_day_member_removal.test.sql`; `profiles_admin.test.sql` no longer sets other hours.
- Not run here (no database): `pnpm db:reset`, `supabase test db`, `pnpm seed`.

**Planned limit as a hard rule; archive projects and people (3 Dec 2026).**
- Migration `20261203000024_planned_limit_enforced.sql`: AFTER INSERT/UPDATE trigger on `work_items` refuses a change that adds hours for the assignee in the task's load week beyond `planned_allocation_cap` % of capacity (same rules as `src/lib/domain/planned-limit.ts`). The app still checks first for a detailed message. Service role / seed are not checked.
- Migration `20261203000023_archive_projects_users.sql`: `archived_at` on projects and profiles; system admins archive/restore (audited). Archived project: tasks, members, settings frozen, no new standups or blockers (old blockers can be resolved), open tasks out of the load. Archived person: removed from active projects (open tasks unassigned via 0022), cannot be assigned or added; hidden from the directory, Team Board and Everyone standup. Restoring a person does not re-add memberships.
- App: Archive / Restore with confirmation on the project header and in Admin → Users (Status column); archived banner and read-only project page; `/projects` Active / Archived tabs; archived projects excluded from buckets, Team Board, invite picker.
- pgTAP: `archive_planned_limit.test.sql` (20 assertions). Not run here (no database): `pnpm db:reset`, `supabase test db`.

**Re-send invitations, leave date rules, fuller history (3 Dec 2026).**
- Invitations expire 14 days after they are created (0008). Migration `20261203000025_resend_invite_leave_dates_history.sql` adds `resend_invitation`: the inviter or a system admin renews a pending or expired invitation for another 14 days (same link; audited `invite_resend`). The invitations table offers Re-send on pending and expired rows.
- Leave: working days only, not in the past, at most a year ahead – `leaveDateError` (vitest) in the action, a DB trigger for every signed-in writer; the date input is limited too. Existing rows are untouched and can still be removed.
- History: type and external-reference changes are recorded (new event types) and shown under a "Details" filter; `remaining_changed` rows are no longer written (they duplicated estimate/status events and used up the 200-event limit). `rls_setup` and `items_history` pgTAP suites updated; new suite `resend_leave_history.test.sql`.
- Start standup on the project page: not needed (standups are run for all projects at once).
- Not run here (no database): `pnpm db:reset`, `supabase test db`.

**One business date, standups that close themselves, invitations for system admins (3 Dec 2026).**
- Migration `20261203000026_company_time_zone.sql`: everyone is in India, so "today" is the Asia/Kolkata date for every person in the database (`private.company_today()`; `user_today` returns it) and in the app (`COMPANY_TIME_ZONE`, `companyToday()`): Team Board, person page, My Day, planned limit, leave, standup dates and day counts agree. Profile time zones only format clock times.
- Migration `20261203000027_standup_autoclose_invites_sysadmin.sql`: a standup not ended closes automatically 2 h after it started or at the end of its business day (summary notes it); only one standup runs per project plus one for everyone – Start opens the running one. Only system admins invite or re-send; the project Members tab tells Leads to ask a system admin. pgTAP: `standup_autoclose_invites.test.sql`; `invitations.test.sql` disables the new trigger to keep testing the RPC's per-project rules; `resend_leave_history.test.sql` updated.
- Start standup on the project page: not built (standups run for all projects at once).
- Not run here (no database): `pnpm db:reset`, `supabase test db`.

**Company holidays (3 Dec 2026, FR-TEAM-04 from the Should list).**
- Migration `20261203000028_company_holidays.sql`: holidays are company-wide (location `IN`; every profile defaults to it, empty locations set to `IN`), weekdays only, named, audited. Before this no profile had a location and the table was empty, so no holiday was ever counted.
- `/admin` → Public holidays (India): add, rename (same date) and remove; system admins only (RLS).
- The same list now feeds capacity (already did), stale flags, days in phase, phase history, blocker age (incl. "red after 1 day") and My Day's "yesterday" – Team Board, project board, buckets, task panel, Blockers page, Standup Mode.
- Tests: vitest (stale and blocker age over a holiday); pgTAP `company_holidays.test.sql`. Not run here (no database): `pnpm db:reset`, `supabase test db`.

**Who resolves blockers (3 Dec 2026).**
- Migration `20261203000029_assignee_resolves_blockers.sql`: the task's assignee may resolve blockers on their own task, as well as the raiser, the owner, a Lead of the project and system admins.
- The task panel shows Resolve only to those people (`canResolveBlocker`); others see who can resolve it. A refused resolve now explains why instead of "item not found". pgTAP: `resolve_blockers.test.sql`.
- Not run here (no database): `pnpm db:reset`, `supabase test db`.
- Blocker owner dropped in favour of the task's assignee (no picker to maintain): the Blockers page filter is Any / On my tasks / Unassigned tasks, the summary is "By assignee", the open-blockers tile counts blockers on your tasks; owner text removed from the task panel, Team Board and My Day; `raiseBlocker` no longer takes an owner. `blockers.owner_id` stays in the schema (null) in case an owner picker is wanted later.

**Project rules restored (3 Dec 2026).**
- Migration `20261203000030_invitation_rpcs_private.sql`: the three invitation RPCs follow the private SECURITY DEFINER + public SECURITY INVOKER wrapper rule (same names, arguments and behaviour). anon can still preview an invitation and nothing else in `private`. pgTAP: `invitation_rpcs_private.test.sql`.
- Standup page: `loadStandupScreen()` returns plain data inside the page's `try`; `<StandupScreenView>` builds the screen after it (no JSX inside try/catch, no component called as a function). No visible change.
- Not run here (no database): `pnpm db:reset`, `supabase test db`.
