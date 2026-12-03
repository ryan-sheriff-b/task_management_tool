# StandupHub

Daily standup and task management, organised by project: each person's bucket of work across
projects, availability (capacity vs load), blockers with ageing, a timed Standup Mode with a
copyable summary, and a full item history. Spec: *Daily Standup & Task Management Dashboard –
Requirements Specification v0.4*. Plan and requirement IDs: [`PHASE1_PLAN.md`](PHASE1_PLAN.md).

**Stack:** Next.js 16 (App Router, TypeScript) · Tailwind 4 + shadcn/ui · Supabase (Postgres + Auth)
via `@supabase/ssr` · zod · date-fns + `@date-fns/tz` · vitest · pgTAP. Package manager: pnpm.

## Security model (read this first)

- **Postgres enforces access.** Every table has Row Level Security; app code never relies on
  hidden UI. Project scope: you only see projects you are a member of (system admins see all).
- **History and audit are written by database triggers** (`item_events`, `audit_log`). The app
  inserts only timeline comments.
- **Cross-project availability is masked.** `availability_inputs()` returns numbers only for
  projects the viewer is not in, labelled with the client code (NFR-08).
- **The service-role key is for `scripts/` only** (`src/lib/supabase/admin.ts`, `server-only`).
  CI fails if request code imports it or if a secret appears in the client bundle.
- **Sign-in:** Google Workspace SSO, limited to company domains by the `before_user_created`
  hook. A dev-only magic link exists for local work (`NEXT_PUBLIC_ENABLE_DEV_LOGIN=true`).

## Local development

Prerequisites: Node 24, pnpm, Docker (or OrbStack), Supabase CLI.

```bash
pnpm install
supabase start            # local Postgres, Auth, Mailpit (http://127.0.0.1:54324)
cp .env.example .env.local   # then fill in the values printed by `supabase status`
pnpm db:reset             # re-applies all migrations
pnpm seed                 # demo users, projects, leave, ~40 items, a blocker
pnpm dev                  # http://localhost:3000
```

Environment variables (names only; values never go in git):

| Name | Where | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | app | Supabase API URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | app | Public anon key (RLS applies) |
| `NEXT_PUBLIC_SITE_URL` | app | Base URL for auth callbacks |
| `NEXT_PUBLIC_ENABLE_DEV_LOGIN` | app | `true` only in local dev |
| `ALLOWED_EMAIL_DOMAIN_HINT` | app (server) | Google `hd` hint |
| `SUPABASE_SERVICE_ROLE_KEY` | scripts only | Seed/admin scripts. Never in the app or Vercel. |
| `ALLOWED_EMAIL_DOMAINS` | scripts only | Comma-separated sign-up domains written by `pnpm seed` |

Seeded users sign in with the dev magic link: `admin@standuphub.test` (system admin),
`pm@…` (PM of PAY and RTL), `lead1@…`, `lead2@…`, `dev1@…` … `dev6@…`. `dev1` carries the
spec 8.2 load this week (30 h, 1 leave day). Everyone works 9 h/day (migration 0021), so dev1's
capacity is 36 h (83%); the 8 h/day version of the example (32 h, 94% Optimal) is checked in vitest.

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` / `pnpm build` | Run / build the app |
| `pnpm lint` · `pnpm exec tsc --noEmit` | Lint · typecheck |
| `pnpm test` | vitest: domain maths (availability, working days, flags, summary) and validation |
| `supabase test db` | pgTAP: RLS, guards, triggers, RPCs (`supabase/tests/*.test.sql`) |
| `pnpm db:reset` · `pnpm db:types` | Re-apply migrations · regenerate `src/lib/supabase/database.types.ts` |
| `pnpm seed` · `pnpm smoke` | Seed demo data · auth smoke test |
| `pnpm seed:rlj` | After `pnpm seed`: the fully populated "RL x Jira Integration" demo project (history, blockers, updates, a past standup). Re-runnable. |
| `pnpm seed:remote` | Seed a cloud project (staging/production) with all demo data. Fill `.env.seed-prod` from `.env.seed-prod.example`; asks you to type the project ref first. |

## Layout

```
supabase/migrations/   0001 core schema · 0002 helpers · 0003 RLS core · 0004 setup RLS + audit
                       0005 items, history, blockers, updates, standups · 0006 availability RPC
                       0007 sysadmin profile updates · 0008 invitations · 0009 service-role timestamps
                       0010 multi-team standups (superseded) · 0011 remove teams (people by project)
                       0012 weekly allocation grid + 80% limit (superseded) · 0013 drop allocations
supabase/tests/        pgTAP suites
src/lib/domain/        pure business maths + vitest (no DB access)
src/lib/data/          server-only reads (user JWT → RLS)
src/lib/validation/    zod schemas for every Server Action
src/app/(app)/         screens: my-day, board (Team Board), standup/[sid], blockers, people/[id],
                       projects/[id], admin; */actions.ts are the Server Actions
src/components/        bucket, item panel (?item=<id>), availability bar, standup, shared UI
```

## Deploying

See [`docs/DEPLOY.md`](docs/DEPLOY.md) (Vercel + Supabase Cloud, staging first) and
[`docs/SETUP_GOOGLE_SSO.md`](docs/SETUP_GOOGLE_SSO.md).
