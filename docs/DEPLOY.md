# Deploying StandupHub (block 7)

Target per decision D1: **Next.js on Vercel + Supabase Cloud**. Deploy to **staging first**; promote
to production only after the checklist below passes. This replaces NFR-13 (AWS single-tenant) and
needs **IT Security sign-off** before production.

> Steps that create cloud resources, set secrets or change DNS are done by a person with access
> to the company Vercel and Supabase accounts. Nothing here should be scripted with personal keys.

## 1. Supabase Cloud project (staging)

1. Create a project in the company Supabase organisation (region close to users, e.g. Mumbai).
2. Link and push the schema from a clean checkout:
   ```bash
   supabase link --project-ref <staging-ref>
   supabase db push
   ```
3. Authentication → Providers: **disable Email/password**, enable **Google** (see
   `docs/SETUP_GOOGLE_SSO.md`). Set the Site URL and redirect URL to the staging domain
   (`https://<staging-domain>/auth/callback`).
4. Authentication → Hooks: enable **Before user created** → `public.hook_before_user_created`.
5. Set the allowed sign-up domains (SQL editor, as the project owner):
   ```sql
   update public.app_settings set allowed_email_domains = '{makoitlab.com}' where id;
   ```
6. Make the first system admin after their first sign-in:
   ```sql
   update public.profiles set global_role = 'system_admin' where email = '<admin email>';
   ```
   (Run as the project owner; the change is written to `audit_log`.)
7. Do **not** run `pnpm seed` against staging with real users present; it creates demo accounts.

## 2. Vercel project

1. Import the GitHub repository; framework preset Next.js; build command `pnpm build`.
2. Environment variables (Production and Preview, encrypted):
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL`,
   `ALLOWED_EMAIL_DOMAIN_HINT`. Leave `NEXT_PUBLIC_ENABLE_DEV_LOGIN` unset (false).
   **Never** add `SUPABASE_SERVICE_ROLE_KEY` to Vercel – the app does not use it.
3. Turn on Deployment Protection for previews and, where the plan allows, an IP allow-list.

## 3. Release checklist (security, spec §11.4)

- [ ] CI green: audit, lint, typecheck, vitest, build, secret scans, pgTAP.
- [ ] `supabase test db` passes against a fresh `supabase db reset` locally.
- [ ] Staging Google SSO works for a company account; a non-company account is refused (403).
- [ ] A member cannot open another project's page (403) and sees none of its items.
- [ ] Another person's bucket is read-only unless you administer their project; an edit attempt changes nothing.
- [ ] Response headers on staging include CSP, HSTS, X-Frame-Options DENY, Referrer-Policy,
      Permissions-Policy (`curl -sI https://<staging-domain>/login`).
- [ ] No secrets in the browser bundle:
      `grep -rlE "service_role|SUPABASE_SERVICE_ROLE_KEY|sb_secret_" .next/static` finds nothing.
- [ ] Audit log shows sign-ins, role changes, membership and leave changes.
- [ ] Mock standup with 6 seeded members (local) finishes in under 15 minutes and the summary copies.
- [ ] IT Security sign-off recorded for D1 (Vercel + Supabase instead of AWS).

## 4. Rollback

Vercel: promote the previous deployment. Database: migrations are forward-only; write a new
migration to undo a change. Take a Supabase backup (or confirm PITR) before each `db push`.
