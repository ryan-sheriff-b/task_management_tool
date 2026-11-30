-- Invitations: invite people by email before they have signed in (Phase 1).
-- An admin or project manager records the global role, project memberships and optional team and
-- lead for an address. Sign-up applies the invitation (handle_new_user); an invitation for someone
-- who already has an account is applied at once. Every write goes through the RPCs below: the
-- authenticated role has select only on these tables.
-- Requirements: FR-TEAM-01 (users and roles), NFR-06 (audit), NFR-13 (company sign-up domains).

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+$'),
  name text check (char_length(name) <= 120),
  global_role public.global_role not null default 'user',
  team_id uuid references public.teams (id) on delete set null,
  lead_id uuid references public.profiles (id) on delete set null,
  invited_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  accepted_at timestamptz,
  accepted_user_id uuid references public.profiles (id) on delete set null,
  revoked_at timestamptz
);

-- One open (not accepted, not revoked) invitation per address. Expired rows still count here, so
-- create_invitation revokes expired rows before it inserts a new one.
create unique index invitations_one_open_per_email
  on public.invitations (email)
  where accepted_at is null and revoked_at is null;
create index invitations_invited_by_idx on public.invitations (invited_by);

create table public.invitation_projects (
  invitation_id uuid not null references public.invitations (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  project_role public.project_role not null default 'member',
  primary key (invitation_id, project_id)
);
create index invitation_projects_project_idx on public.invitation_projects (project_id);

alter table public.invitations enable row level security;
alter table public.invitation_projects enable row level security;

revoke all on public.invitations, public.invitation_projects from anon, authenticated;
grant select on public.invitations, public.invitation_projects to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security: read only. The inviter and system admins see an invitation; the project
-- rows follow their parent.
-- ---------------------------------------------------------------------------
create policy invitations_select_inviter_or_sysadmin on public.invitations
  for select to authenticated
  using (private.is_sysadmin() or invited_by = (select auth.uid()));

create policy invitation_projects_select_via_invitation on public.invitation_projects
  for select to authenticated
  using (exists (select 1 from public.invitations i where i.id = invitation_projects.invitation_id));

-- ---------------------------------------------------------------------------
-- Applying an invitation to a person (sign-up trigger or create_invitation for an existing account)
-- ---------------------------------------------------------------------------
create or replace function private.apply_invitation(p_invitation_id uuid, p_user_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_inv public.invitations%rowtype;
  v_lead_id uuid;
begin
  select * into v_inv
  from public.invitations
  where id = p_invitation_id
  for update;

  if not found or v_inv.accepted_at is not null or v_inv.revoked_at is not null
     or v_inv.expires_at <= now() then
    return;
  end if;

  -- Never downgrade: an existing project admin stays admin.
  insert into public.project_members as pm (project_id, user_id, project_role)
  select ip.project_id, p_user_id, ip.project_role
  from public.invitation_projects ip
  where ip.invitation_id = p_invitation_id
  on conflict (project_id, user_id) do update
    set project_role = case
      when pm.project_role = 'admin' or excluded.project_role = 'admin' then 'admin'::public.project_role
      else 'member'::public.project_role
    end;

  -- The lead is kept only while they still lead that team (team_members has a foreign key to team_leads).
  if v_inv.team_id is not null then
    v_lead_id := null;
    if v_inv.lead_id is not null and exists (
      select 1 from public.team_leads tl
      where tl.team_id = v_inv.team_id and tl.user_id = v_inv.lead_id
    ) then
      v_lead_id := v_inv.lead_id;
    end if;

    insert into public.team_members as tm (team_id, user_id, lead_id)
    values (v_inv.team_id, p_user_id, v_lead_id)
    on conflict (team_id, user_id) do update
      set lead_id = coalesce(excluded.lead_id, tm.lead_id);
  end if;

  -- The invited name replaces only the placeholder name (the email local part).
  if v_inv.name is not null then
    update public.profiles p
    set name = v_inv.name
    where p.id = p_user_id and p.name = split_part(p.email, '@', 1);
  end if;

  -- Raising the role is the only change. The profile guard lets this through because the caller is
  -- the auth service (auth.uid() is null) or a system admin (create_invitation requires one).
  if v_inv.global_role = 'system_admin' then
    update public.profiles p
    set global_role = 'system_admin'
    where p.id = p_user_id and p.global_role <> 'system_admin';
  end if;

  update public.invitations
  set accepted_at = now(), accepted_user_id = p_user_id
  where id = p_invitation_id;

  insert into public.audit_log (actor_id, action, entity, entity_id, detail)
  values (
    coalesce((select auth.uid()), p_user_id),
    'invite_accept',
    'invitations',
    p_invitation_id::text,
    jsonb_build_object(
      'email', v_inv.email,
      'global_role', v_inv.global_role,
      'team', v_inv.team_id is not null,
      'projects', (select count(*) from public.invitation_projects ip where ip.invitation_id = p_invitation_id),
      'via', case when (select auth.uid()) is null then 'sign_up' else 'existing_account' end
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: create an invitation
-- p_projects = [{"project_id": "<uuid>", "project_role": "admin" | "member"}]
-- ---------------------------------------------------------------------------
create or replace function public.create_invitation(
  p_email text,
  p_name text,
  p_global_role public.global_role,
  p_projects jsonb,
  p_team_id uuid,
  p_lead_id uuid
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_is_sysadmin boolean := private.is_sysadmin();
  v_email text := lower(btrim(p_email));
  v_name text := nullif(btrim(p_name), '');
  v_profile_id uuid;
  v_invitation_id uuid;
begin
  if v_caller is null then
    raise exception 'You must be signed in to invite people.' using errcode = '42501';
  end if;

  if v_email is null or char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+$' then
    raise exception 'Enter a valid email address.' using errcode = '22023';
  end if;
  if v_name is not null and char_length(v_name) > 120 then
    raise exception 'Use 120 characters or fewer for the name.' using errcode = '22023';
  end if;

  -- An invitation lets its address sign up even outside the company domains (see the hook below).
  -- Only system admins may open that door (NFR-13); PMs and leads invite company addresses only.
  if not v_is_sysadmin and not (
    substring(v_email from '@([^@]*)$') = any (
      coalesce((select s.allowed_email_domains from public.app_settings s where s.id = true), '{}')
    )
  ) then
    raise exception 'Only system administrators can invite addresses outside the company domain.'
      using errcode = '42501';
  end if;

  -- Global role and team: system admins always; team leads may add people to their own team.
  if p_global_role <> 'user' and not v_is_sysadmin then
    raise exception 'Only system administrators can grant the system admin role.' using errcode = '42501';
  end if;
  if p_team_id is not null and not (v_is_sysadmin or private.is_lead_of_team(p_team_id)) then
    raise exception 'Only system administrators or leads of that team can add people to it.' using errcode = '42501';
  end if;
  if p_lead_id is not null and (p_team_id is null or not exists (
    select 1 from public.team_leads tl
    where tl.team_id = p_team_id and tl.user_id = p_lead_id
  )) then
    raise exception 'That lead is not a lead of the selected team.' using errcode = '23514';
  end if;

  -- Projects: at least one, each with a valid role. Non-system admins must administer every one.
  if p_projects is null or jsonb_typeof(p_projects) is distinct from 'array' then
    raise exception 'Choose at least one project.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_projects) = 0 then
    raise exception 'Choose at least one project.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_projects) as e
    where jsonb_typeof(e) is distinct from 'object'
       or (e ->> 'project_id') is null
       or (e ->> 'project_role') not in ('admin', 'member')
  ) then
    raise exception 'Each project needs a project_id and a project_role of admin or member.' using errcode = '22023';
  end if;
  if not v_is_sysadmin and exists (
    select 1 from jsonb_array_elements(p_projects) as e
    where not private.is_project_admin((e ->> 'project_id')::uuid)
  ) then
    raise exception 'You do not have permission to invite to one of these projects.' using errcode = '42501';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_projects) as e
    where not exists (select 1 from public.projects pr where pr.id = (e ->> 'project_id')::uuid)
  ) then
    raise exception 'One of the selected projects no longer exists.' using errcode = '23503';
  end if;

  -- An open invitation past its expiry no longer counts: revoke it so the one-open-per-email index
  -- admits the new one. A still-pending invitation blocks a second one.
  update public.invitations
  set revoked_at = now()
  where email = v_email and accepted_at is null and revoked_at is null and expires_at <= now();

  if exists (
    select 1 from public.invitations
    where email = v_email and accepted_at is null and revoked_at is null
  ) then
    raise exception 'An invitation for this email is already pending' using errcode = '23505';
  end if;

  select p.id into v_profile_id
  from public.profiles p
  where lower(p.email) = v_email;

  insert into public.invitations (email, name, global_role, team_id, lead_id, invited_by)
  values (v_email, v_name, p_global_role, p_team_id, p_lead_id, v_caller)
  returning id into v_invitation_id;

  -- The same project twice keeps the stronger role (enum order: admin sorts first).
  insert into public.invitation_projects (invitation_id, project_id, project_role)
  select v_invitation_id, r.project_id, r.project_role
  from (
    select distinct on ((e ->> 'project_id')::uuid)
      (e ->> 'project_id')::uuid as project_id,
      (e ->> 'project_role')::public.project_role as project_role
    from jsonb_array_elements(p_projects) as e
    order by (e ->> 'project_id')::uuid, (e ->> 'project_role')::public.project_role
  ) as r;

  insert into public.audit_log (actor_id, action, entity, entity_id, detail)
  values (
    v_caller,
    'invite_create',
    'invitations',
    v_invitation_id::text,
    jsonb_build_object(
      'email', v_email,
      'global_role', p_global_role,
      'team', p_team_id is not null,
      'projects', (select count(*) from public.invitation_projects ip where ip.invitation_id = v_invitation_id),
      'existing_account', v_profile_id is not null
    )
  );

  -- Someone who already has an account gets the access now.
  if v_profile_id is not null then
    perform private.apply_invitation(v_invitation_id, v_profile_id);
  end if;

  return v_invitation_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: revoke a pending invitation (the inviter or a system admin)
-- ---------------------------------------------------------------------------
create or replace function public.revoke_invitation(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_inv public.invitations%rowtype;
begin
  if v_caller is null then
    raise exception 'You must be signed in to revoke an invitation.' using errcode = '42501';
  end if;

  select * into v_inv
  from public.invitations
  where id = p_id
  for update;

  if not found or not (private.is_sysadmin() or v_inv.invited_by = v_caller) then
    raise exception 'That invitation was not found, or you do not have permission to revoke it.' using errcode = '42501';
  end if;

  if v_inv.accepted_at is not null or v_inv.revoked_at is not null or v_inv.expires_at <= now() then
    raise exception 'Only pending invitations can be revoked.' using errcode = '22023';
  end if;

  update public.invitations set revoked_at = now() where id = p_id;

  insert into public.audit_log (actor_id, action, entity, entity_id, detail)
  values (v_caller, 'invite_revoke', 'invitations', p_id::text, jsonb_build_object('email', v_inv.email));
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: what the login page may show for an invitation id (callable by anon).
-- Returns only the address, the inviter's name, the status and the expiry: never projects or roles.
-- ---------------------------------------------------------------------------
create or replace function public.invitation_preview(p_id uuid)
returns table (email text, inviter_name text, status text, expires_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select
    i.email,
    coalesce(inviter.name, 'A StandupHub administrator'),
    case
      when i.accepted_at is not null then 'accepted'
      when i.revoked_at is not null then 'revoked'
      when i.expires_at <= now() then 'expired'
      else 'pending'
    end,
    i.expires_at
  from public.invitations i
  left join public.profiles inviter on inviter.id = i.invited_by
  where i.id = p_id;
$$;

-- ---------------------------------------------------------------------------
-- Sign-up trigger: also apply a pending invitation for the new address
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_invitation_id uuid;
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

  select i.id into v_invitation_id
  from public.invitations i
  where i.email = lower(new.email)
    and i.accepted_at is null
    and i.revoked_at is null
    and i.expires_at > now();

  if v_invitation_id is not null then
    perform private.apply_invitation(v_invitation_id, new.id);
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Auth hook: a pending invitation admits its exact address even outside the company domains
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

  if v_email is not null and exists (
    select 1 from public.invitations i
    where i.email = v_email
      and i.accepted_at is null
      and i.revoked_at is null
      and i.expires_at > now()
  ) then
    return '{}'::jsonb;
  end if;

  return jsonb_build_object(
    'error',
    jsonb_build_object('http_code', 403, 'message', 'Sign-in is limited to company accounts.')
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants (audit rows for create, revoke and accept are written by the definer functions above)
-- ---------------------------------------------------------------------------
revoke execute on function private.apply_invitation(uuid, uuid) from public, anon, authenticated;

revoke execute on function public.create_invitation(text, text, public.global_role, jsonb, uuid, uuid) from public, anon;
grant execute on function public.create_invitation(text, text, public.global_role, jsonb, uuid, uuid) to authenticated;

revoke execute on function public.revoke_invitation(uuid) from public, anon;
grant execute on function public.revoke_invitation(uuid) to authenticated;

revoke execute on function public.invitation_preview(uuid) from public;
grant execute on function public.invitation_preview(uuid) to anon, authenticated;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

revoke execute on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
