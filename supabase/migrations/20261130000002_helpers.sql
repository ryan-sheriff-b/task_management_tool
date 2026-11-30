-- Access helpers, auth trigger and auth hook (Phase 1, Block 1). Source: PHASE1_PLAN.md sections 4.1, 4.5.
-- Every SECURITY DEFINER function: language sql/plpgsql, set search_path = '', fully-qualified names.

create schema if not exists private;
grant usage on schema private to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Access helpers (called from RLS policies, so they bypass RLS on the tables they read)
-- ---------------------------------------------------------------------------
create or replace function private.is_sysadmin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.global_role = 'system_admin'
  );
$$;

create or replace function private.is_project_member(pid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.project_members pm
    where pm.project_id = pid
      and pm.user_id = (select auth.uid())
  );
$$;

create or replace function private.is_project_admin(pid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.project_members pm
    where pm.project_id = pid
      and pm.user_id = (select auth.uid())
      and pm.project_role = 'admin'
  );
$$;

-- The caller is a lead of a team that contains uid.
create or replace function private.is_team_lead_of(uid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.team_leads tl
    join public.team_members tm on tm.team_id = tl.team_id
    where tl.user_id = (select auth.uid())
      and tm.user_id = uid
  );
$$;

-- The caller and uid share a team, or the caller leads a team that contains uid.
create or replace function private.is_teammate(uid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.team_members me
    join public.team_members other on other.team_id = me.team_id
    where me.user_id = (select auth.uid())
      and other.user_id = uid
  ) or private.is_team_lead_of(uid);
$$;

-- The caller is a project admin of a project in which uid is a member.
create or replace function private.is_pm_of_user(uid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.project_members admin_pm
    join public.project_members target_pm on target_pm.project_id = admin_pm.project_id
    where admin_pm.user_id = (select auth.uid())
      and admin_pm.project_role = 'admin'
      and target_pm.user_id = uid
  );
$$;

create or replace function private.can_view_user(uid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select uid = (select auth.uid())
    or private.is_teammate(uid)
    or private.is_team_lead_of(uid)
    or private.is_pm_of_user(uid)
    or private.is_sysadmin();
$$;

create or replace function private.can_edit_item(p_project_id uuid, p_assignee_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    p_assignee_id = (select auth.uid())
    or (private.is_project_member(p_project_id) and private.is_team_lead_of(p_assignee_id))
    or private.is_project_admin(p_project_id)
    or private.is_sysadmin(),
    false
  );
$$;

-- ---------------------------------------------------------------------------
-- Profile creation on sign-up
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email, name)
  values (
    new.id,
    new.email,
    coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      split_part(new.email, '@', 1)
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Auth hook: reject sign-ups outside the allowed company domains (NFR-01, NFR-13)
-- ---------------------------------------------------------------------------
create or replace function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(event -> 'user' ->> 'email');
  v_domain text;
  v_allowed text[];
begin
  -- Take the part after the LAST '@' so "a@standuphub.test@evil.com" is judged as evil.com.
  v_domain := substring(v_email from '@([^@]*)$');

  select s.allowed_email_domains
    into v_allowed
    from public.app_settings s
    where s.id = true;

  if v_domain is not null and v_domain <> '' and v_domain = any (coalesce(v_allowed, '{}')) then
    return '{}'::jsonb;
  end if;

  return jsonb_build_object(
    'error',
    jsonb_build_object('http_code', 403, 'message', 'Sign-in is limited to company accounts.')
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Sign-in audit (called by the auth callback route after a session is created)
-- ---------------------------------------------------------------------------
create or replace function public.log_sign_in()
returns void
language sql security definer set search_path = ''
as $$
  insert into public.audit_log (actor_id, action, entity, entity_id)
  values ((select auth.uid()), 'sign_in', 'auth', (select auth.uid())::text);
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function private.is_sysadmin() from public, anon;
revoke execute on function private.is_project_member(uuid) from public, anon;
revoke execute on function private.is_project_admin(uuid) from public, anon;
revoke execute on function private.is_team_lead_of(uuid) from public, anon;
revoke execute on function private.is_teammate(uuid) from public, anon;
revoke execute on function private.is_pm_of_user(uuid) from public, anon;
revoke execute on function private.can_view_user(uuid) from public, anon;
revoke execute on function private.can_edit_item(uuid, uuid) from public, anon;

grant execute on function private.is_sysadmin() to authenticated;
grant execute on function private.is_project_member(uuid) to authenticated;
grant execute on function private.is_project_admin(uuid) to authenticated;
grant execute on function private.is_team_lead_of(uuid) to authenticated;
grant execute on function private.is_teammate(uuid) to authenticated;
grant execute on function private.is_pm_of_user(uuid) to authenticated;
grant execute on function private.can_view_user(uuid) to authenticated;
grant execute on function private.can_edit_item(uuid, uuid) to authenticated;

-- Trigger functions only run as triggers; no direct API execution needed.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Auth hook: only the auth service may call it.
grant usage on schema public to supabase_auth_admin;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
revoke execute on function public.hook_before_user_created(jsonb) from authenticated, anon, public;

revoke execute on function public.log_sign_in() from public, anon;
grant execute on function public.log_sign_in() to authenticated;
