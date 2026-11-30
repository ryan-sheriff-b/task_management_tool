@AGENTS.md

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

## Commands
- `pnpm dev` · `pnpm build` · `pnpm lint` · `pnpm test` (vitest)
- `supabase start` · `pnpm db:reset` (re-applies migrations) · `pnpm db:types` (regenerates `src/lib/supabase/database.types.ts`) · `supabase test db` (pgTAP) · `pnpm seed`
