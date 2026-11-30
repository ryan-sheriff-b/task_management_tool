# Set up Google sign-in (NFR-01)

Two environments use the same Google OAuth client but different redirect URLs:
**local** (Supabase CLI on this Mac) and **hosted** (Supabase Cloud + Vercel).
Replace `yourcompany.com` with your Google Workspace domain throughout.

---

## Part A – Google Cloud (once, by a Workspace admin or project owner)

1. Go to https://console.cloud.google.com → project picker → **New project** (e.g. `standuphub`). Make sure it belongs to your company **organization**, not "No organization".
2. Open **Google Auth Platform** (search "OAuth consent screen" if the menu differs) → **Get started**:
   - **App name:** StandupHub · **User support email:** your address
   - **Audience:** **Internal** → only accounts in your Workspace can sign in, and Google does not require app verification.
   - **Contact email:** your address → accept policy → **Create**.
3. **Data access** → **Add or remove scopes** → tick `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile` → **Update** → **Save**.
4. **Clients** → **Create client**:
   - **Application type:** Web application · **Name:** StandupHub
   - **Authorized JavaScript origins:**
     - `http://localhost:3000`
     - `https://<your-app>.vercel.app` (add when you have it)
   - **Authorized redirect URIs** (this is Supabase's callback, *not* the app's):
     - Local: `http://127.0.0.1:54321/auth/v1/callback`
     - Hosted: `https://<project-ref>.supabase.co/auth/v1/callback`
   - **Create** → copy the **Client ID** and **Client secret** (store the secret in your password manager; never commit it).

---

## Part B – Local (this Mac)

1. Create `standuphub/supabase/.env` (git-ignored by `.env*`):
   ```
   SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=<client id>.apps.googleusercontent.com
   SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET=<client secret>
   ```
2. In `supabase/config.jsonc` → `auth.external.google` set `"enabled": true` (leave `skip_nonce_check: true`; it is needed for local Google sign-in).
3. In `standuphub/.env.local` set:
   ```
   ALLOWED_EMAIL_DOMAINS=yourcompany.com
   ALLOWED_EMAIL_DOMAIN_HINT=yourcompany.com
   ```
   - `ALLOWED_EMAIL_DOMAINS` → written to the DB allow-list; the sign-up hook rejects any other domain.
   - `ALLOWED_EMAIL_DOMAIN_HINT` → Google's `hd` hint, so the account picker shows only company accounts.
4. Apply:
   ```bash
   cd ~/Desktop/Agentic_Dashboard/standuphub
   supabase stop && supabase start   # picks up config + supabase/.env
   pnpm seed                          # writes the domain allow-list
   pnpm dev                           # restart so the hint is read
   ```
5. Open http://localhost:3000/login → **Sign in with Google** appears (within ~60 s) → sign in with a `@yourcompany.com` account → you land on My Day.
6. New Google users have no projects yet. To see data, make yourself an admin/member in Studio (http://127.0.0.1:54323 → SQL editor):
   ```sql
   update public.profiles set global_role = 'system_admin' where email = 'you@yourcompany.com';
   insert into public.project_members (project_id, user_id, project_role)
   select p.id, u.id, 'admin' from public.projects p, public.profiles u
   where p.key in ('PAY','RTL') and u.email = 'you@yourcompany.com'
   on conflict do nothing;
   ```

> After `supabase db reset`, run `pnpm seed` again – the reset restores the default allow-list.

---

## Part C – Hosted (Supabase Cloud + Vercel)

1. **Supabase dashboard** → your project → **Authentication → Sign In / Providers → Google** → enable, paste Client ID and Client secret → **Save**. Copy the **Callback URL** shown there and make sure it is in Google's *Authorized redirect URIs* (Part A step 4).
2. **Authentication → Sign In / Providers → Email** → **disable** (SSO only; no magic links in production).
3. **Authentication → URL Configuration:**
   - Site URL: `https://<your-app>.vercel.app`
   - Redirect URLs: `https://<your-app>.vercel.app/auth/callback`
4. **Authentication → Hooks → Before User Created** → Postgres function `public.hook_before_user_created` (the migration creates it).
5. Set the allow-list once in the SQL editor:
   ```sql
   update public.app_settings set allowed_email_domains = '{yourcompany.com}' where id;
   ```
6. **Vercel** → project → Settings → Environment Variables:
   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | project anon / publishable key |
   | `NEXT_PUBLIC_SITE_URL` | `https://<your-app>.vercel.app` |
   | `NEXT_PUBLIC_ENABLE_DEV_LOGIN` | `false` |
   | `ALLOWED_EMAIL_DOMAIN_HINT` | `yourcompany.com` |

   Do **not** add `SUPABASE_SERVICE_ROLE_KEY` to Vercel – the app does not need it.
7. Redeploy → open the Vercel URL → sign in with Google.

---

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `Unsupported provider: provider is not enabled` | Provider still disabled in Supabase (config.jsonc / dashboard), or Supabase not restarted. |
| Google: `redirect_uri_mismatch` | The Supabase callback URL (`…/auth/v1/callback`) is missing from Google's Authorized redirect URIs – must match exactly (`127.0.0.1` ≠ `localhost`). |
| Google: "Access blocked: app is restricted to users within its organization" | You signed in with a personal Gmail account; the app is Internal. Use a company account. |
| Back on /login with "Sign-in did not complete" | Domain not in `app_settings.allowed_email_domains` (run `pnpm seed` locally / the SQL in Part C step 5), or the callback URL isn't in Supabase's Redirect URLs. |
| Signed in but My Day shows no projects | Expected for new users – a PM or system admin must add you to projects (Part B step 6 for local). |
