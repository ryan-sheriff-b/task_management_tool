-- Remove teams: people are organised by project only (Phase 1 change requested 1 Dec 2026).
-- Admins invite people and assign them to projects and tasks; the Team Board shows everyone
-- (on projects and not yet on one). Requirements: FR-TEAM-01/02/03, FR-STD-01..07, NFR-02, NFR-06.
--
-- Semantics after this migration:
--   "lead of a person"  = a project admin (PM) of a project that person is a member of
--   "teammate"          = someone who shares a project with you
--   standup session     = one project (project_id) or everyone (project_id null, system admins)
--
-- DATA LOSS (intended): all teams, team leads, team members and existing standup sessions
-- (they were team-based) are deleted. Invitation team/lead choices are dropped.

-- ---------------------------------------------------------------------------
-- 1. Re-point the shared access helpers from teams to projects. Every RLS policy that calls
--    them (allocations, leave, non-project time, daily updates, item edits, profiles) now follows
--    project membership without being rewritten.
-- ---------------------------------------------------------------------------
create or replace function private.is_team_lead_of(uid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  -- "Lead" = project admin of a project that uid belongs to.
  select exists (
    select 1
    from public.project_members admin_pm
    join public.project_members target_pm on target_pm.project_id = admin_pm.project_id
    where admin_pm.user_id = (select auth.uid())
      and admin_pm.project_role = 'admin'
      and target_pm.user_id = uid
  );
$$;

create or replace function private.is_teammate(uid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  -- "Teammate" = shares at least one project.
  select exists (
    select 1
    from public.project_members me
    join public.project_members other on other.project_id = me.project_id
    where me.user_id = (select auth.uid())
      and other.user_id = uid
  );
$$;

-- People who assign others (project admins, system admins) may browse the directory.
create or replace function private.can_browse_directory()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_sysadmin()
    or exists (
      select 1 from public.project_members pm
      where pm.user_id = (select auth.uid()) and pm.project_role = 'admin'
    );
$$;

-- ---------------------------------------------------------------------------
-- 2. Standup settings move to projects.
-- ---------------------------------------------------------------------------
alter table public.projects
  add column standup_time time not null default '10:00',
  add column timebox_min int not null default 15 check (timebox_min between 5 and 120),
  add column timezone text not null default 'Asia/Kolkata';

-- ---------------------------------------------------------------------------
-- 3. Standup sessions: one project, or everyone (system admins).
-- ---------------------------------------------------------------------------
drop policy if exists standup_sessions_select_team on public.standup_sessions;
drop policy if exists standup_sessions_insert_lead on public.standup_sessions;

delete from public.standup_sessions;  -- team-based sessions cannot be mapped to projects

alter table public.standup_sessions drop constraint if exists standup_sessions_one_shape;
alter table public.standup_sessions drop column team_id;
alter table public.standup_sessions drop column team_ids;
alter table public.standup_sessions drop column lead_id;
alter table public.standup_sessions
  add column project_id uuid references public.projects (id) on delete cascade;  -- null = everyone

drop index if exists public.standup_sessions_team_date_idx;
create index standup_sessions_project_started_idx on public.standup_sessions (project_id, started_at desc);

create policy standup_sessions_select_project_or_sysadmin on public.standup_sessions
  for select to authenticated
  using (
    private.is_sysadmin()
    or (project_id is not null and private.is_project_member(project_id))
  );

create policy standup_sessions_insert_project_admin_or_sysadmin on public.standup_sessions
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (
      private.is_sysadmin()
      or (project_id is not null and private.is_project_admin(project_id))
    )
  );
-- standup_sessions_update_starter (created_by = caller) is unchanged.

create or replace function private.standup_sessions_before_write()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    if v_uid is not null then
      new.created_by := v_uid;
      new.started_at := now();
      new.ended_at := null;
    end if;
    return new;
  end if;

  new.project_id := old.project_id;
  new.created_by := old.created_by;
  new.started_at := old.started_at;
  new.date := old.date;
  if old.ended_at is not null then
    -- An ended session keeps its record; only the summary text may still be edited.
    new.ended_at := old.ended_at;
    new.attendance := old.attendance;
    new.per_person_secs := old.per_person_secs;
    new.parking_lot := old.parking_lot;
  elsif new.ended_at is not null and v_uid is not null then
    new.ended_at := now();
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Invitations: no team or lead; system admins may invite someone with no project yet.
-- ---------------------------------------------------------------------------
create or replace function private.apply_invitation(p_invitation_id uuid, p_user_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_inv public.invitations%rowtype;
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

  -- The invited name replaces only the placeholder name (the email local part).
  if v_inv.name is not null then
    update public.profiles p
    set name = v_inv.name
    where p.id = p_user_id and p.name = split_part(p.email, '@', 1);
  end if;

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
      'projects', (select count(*) from public.invitation_projects ip where ip.invitation_id = p_invitation_id),
      'via', case when (select auth.uid()) is null then 'sign_up' else 'existing_account' end
    )
  );
end;
$$;

drop function if exists public.create_invitation(text, text, public.global_role, jsonb, uuid, uuid);

-- p_projects = [{"project_id": "<uuid>", "project_role": "admin" | "member"}] – may be empty for
-- system admins (the person appears under "Not on a project" until assigned).
create or replace function public.create_invitation(
  p_email text,
  p_name text,
  p_global_role public.global_role,
  p_projects jsonb
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_is_sysadmin boolean := private.is_sysadmin();
  v_email text := lower(btrim(p_email));
  v_name text := nullif(btrim(p_name), '');
  v_projects jsonb := coalesce(p_projects, '[]'::jsonb);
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

  -- Only system admins may invite addresses outside the company domains (NFR-13).
  if not v_is_sysadmin and not (
    substring(v_email from '@([^@]*)$') = any (
      coalesce((select s.allowed_email_domains from public.app_settings s where s.id = true), '{}')
    )
  ) then
    raise exception 'Only system administrators can invite addresses outside the company domain.'
      using errcode = '42501';
  end if;

  if p_global_role <> 'user' and not v_is_sysadmin then
    raise exception 'Only system administrators can grant the system admin role.' using errcode = '42501';
  end if;

  if jsonb_typeof(v_projects) is distinct from 'array' then
    raise exception 'Projects must be a list.' using errcode = '22023';
  end if;
  -- Project admins invite onto their projects; only system admins may invite with no project.
  if jsonb_array_length(v_projects) = 0 and not v_is_sysadmin then
    raise exception 'Choose at least one project.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_projects) as e
    where jsonb_typeof(e) is distinct from 'object'
       or (e ->> 'project_id') is null
       or (e ->> 'project_role') not in ('admin', 'member')
  ) then
    raise exception 'Each project needs a project_id and a project_role of admin or member.' using errcode = '22023';
  end if;
  if not v_is_sysadmin and exists (
    select 1 from jsonb_array_elements(v_projects) as e
    where not private.is_project_admin((e ->> 'project_id')::uuid)
  ) then
    raise exception 'You do not have permission to invite to one of these projects.' using errcode = '42501';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_projects) as e
    where not exists (select 1 from public.projects pr where pr.id = (e ->> 'project_id')::uuid)
  ) then
    raise exception 'One of the selected projects no longer exists.' using errcode = '23503';
  end if;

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

  insert into public.invitations (email, name, global_role, invited_by)
  values (v_email, v_name, p_global_role, v_caller)
  returning id into v_invitation_id;

  insert into public.invitation_projects (invitation_id, project_id, project_role)
  select v_invitation_id, r.project_id, r.project_role
  from (
    select distinct on ((e ->> 'project_id')::uuid)
      (e ->> 'project_id')::uuid as project_id,
      (e ->> 'project_role')::public.project_role as project_role
    from jsonb_array_elements(v_projects) as e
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
      'projects', (select count(*) from public.invitation_projects ip where ip.invitation_id = v_invitation_id),
      'existing_account', v_profile_id is not null
    )
  );

  if v_profile_id is not null then
    perform private.apply_invitation(v_invitation_id, v_profile_id);
  end if;

  return v_invitation_id;
end;
$$;

revoke execute on function public.create_invitation(text, text, public.global_role, jsonb) from public, anon;
grant execute on function public.create_invitation(text, text, public.global_role, jsonb) to authenticated;

alter table public.invitations drop column team_id;
alter table public.invitations drop column lead_id;

-- ---------------------------------------------------------------------------
-- 5. Drop the team tables and their helpers (policies, audit and guard triggers go with them).
-- ---------------------------------------------------------------------------
drop table public.team_members;
drop table public.team_leads;
drop table public.teams;

drop function if exists private.guard_team_member_update();
drop function if exists private.is_team_member(uuid);
drop function if exists private.is_lead_of_team(uuid);
drop function if exists private.in_any_team(uuid[]);
drop function if exists private.leads_all_teams(uuid[]);
