-- Row Level Security, guards and audit for the setup tables (Phase 1, Block 2).
-- Source: PHASE1_PLAN.md sections 4.1, 4.2, 4.3 (item 5) and 4.4.
-- Tables covered: teams, team_leads, team_members, allocations, leave, non_project_time,
-- holidays, audit_log. Work items, events, updates, blockers and standups follow in block 3+.
-- Requirements: FR-TEAM-01/02/03/05/06, NFR-02, NFR-06, NFR-07, NFR-08.

-- ---------------------------------------------------------------------------
-- Extra access helpers
-- ---------------------------------------------------------------------------
create or replace function private.is_team_member(p_team_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.team_members tm
    where tm.team_id = p_team_id
      and tm.user_id = (select auth.uid())
  );
$$;

create or replace function private.is_lead_of_team(p_team_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.team_leads tl
    where tl.team_id = p_team_id
      and tl.user_id = (select auth.uid())
  );
$$;

-- People who assign others to work (project admins, team leads, system admins) may search the
-- company directory. Everyone else only sees the profiles that profiles RLS already allows.
create or replace function private.can_browse_directory()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_sysadmin()
    or exists (
      select 1 from public.project_members pm
      where pm.user_id = (select auth.uid()) and pm.project_role = 'admin'
    )
    or exists (
      select 1 from public.team_leads tl
      where tl.user_id = (select auth.uid())
    );
$$;

-- Widened from the block 1 version: leads are stored in team_leads, not team_members, so a
-- member could not see their own lead. Now anyone in a team (as member or lead) is a teammate of
-- everyone else in that team (as member or lead).
create or replace function private.is_teammate(uid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  with team_people as (
    select tm.team_id, tm.user_id from public.team_members tm
    union
    select tl.team_id, tl.user_id from public.team_leads tl
  )
  select exists (
    select 1
    from team_people me
    join team_people other on other.team_id = me.team_id
    where me.user_id = (select auth.uid())
      and other.user_id = uid
  );
$$;

revoke execute on function private.is_team_member(uuid) from public, anon;
revoke execute on function private.is_lead_of_team(uuid) from public, anon;
revoke execute on function private.can_browse_directory() from public, anon;
grant execute on function private.is_team_member(uuid) to authenticated, service_role;
grant execute on function private.is_lead_of_team(uuid) to authenticated, service_role;
grant execute on function private.can_browse_directory() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Integrity: a member's lead must be a lead of the same team (FR-TEAM-06)
-- ---------------------------------------------------------------------------
alter table public.team_members
  add constraint team_members_lead_is_team_lead_fk
  foreign key (team_id, lead_id)
  references public.team_leads (team_id, user_id)
  on delete set null (lead_id);

-- An allocation belongs to a project membership: removing the member removes their allocations
-- in the same statement (each cascaded delete is still audited by allocations_audit).
alter table public.allocations
  add constraint allocations_membership_fk
  foreign key (project_id, user_id)
  references public.project_members (project_id, user_id)
  on delete cascade;

create index team_members_team_lead_idx on public.team_members (team_id, lead_id);
create index allocations_project_idx on public.allocations (project_id);
create index leave_date_idx on public.leave (date);

-- ---------------------------------------------------------------------------
-- teams
-- ---------------------------------------------------------------------------
create policy teams_select_members_leads_sysadmin on public.teams
  for select to authenticated
  using (private.is_team_member(id) or private.is_lead_of_team(id) or private.is_sysadmin());

create policy teams_insert_sysadmin on public.teams
  for insert to authenticated
  with check (private.is_sysadmin());

-- Leads may change their own team's standup time, timebox and time zone.
create policy teams_update_lead_or_sysadmin on public.teams
  for update to authenticated
  using (private.is_lead_of_team(id) or private.is_sysadmin())
  with check (private.is_lead_of_team(id) or private.is_sysadmin());

create policy teams_delete_sysadmin on public.teams
  for delete to authenticated
  using (private.is_sysadmin());

-- ---------------------------------------------------------------------------
-- team_leads (several leads per team)
-- ---------------------------------------------------------------------------
create policy team_leads_select_team_or_sysadmin on public.team_leads
  for select to authenticated
  using (private.is_team_member(team_id) or private.is_lead_of_team(team_id) or private.is_sysadmin());

create policy team_leads_insert_sysadmin on public.team_leads
  for insert to authenticated
  with check (private.is_sysadmin());

create policy team_leads_delete_sysadmin on public.team_leads
  for delete to authenticated
  using (private.is_sysadmin());

-- ---------------------------------------------------------------------------
-- team_members
-- ---------------------------------------------------------------------------
create policy team_members_select_team_or_sysadmin on public.team_members
  for select to authenticated
  using (private.is_team_member(team_id) or private.is_lead_of_team(team_id) or private.is_sysadmin());

create policy team_members_insert_sysadmin on public.team_members
  for insert to authenticated
  with check (private.is_sysadmin());

-- Leads may reassign members of their own team to another lead of that team (FR-TEAM-06).
-- The guard below stops a lead from changing anything except lead_id.
create policy team_members_update_lead_or_sysadmin on public.team_members
  for update to authenticated
  using (private.is_lead_of_team(team_id) or private.is_sysadmin())
  with check (private.is_lead_of_team(team_id) or private.is_sysadmin());

create policy team_members_delete_sysadmin on public.team_members
  for delete to authenticated
  using (private.is_sysadmin());

create or replace function private.guard_team_member_update()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if (new.team_id, new.user_id) is distinct from (old.team_id, old.user_id)
     and (select auth.uid()) is not null
     and not private.is_sysadmin() then
    raise exception 'only system administrators can move a member to another team'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger team_members_guard_update
  before update on public.team_members
  for each row execute function private.guard_team_member_update();

-- ---------------------------------------------------------------------------
-- allocations (FR-TEAM-02)
-- ---------------------------------------------------------------------------
create policy allocations_select_project_member_self_or_sysadmin on public.allocations
  for select to authenticated
  using (
    private.is_project_member(project_id)
    or user_id = (select auth.uid())
    or private.is_sysadmin()
  );

create policy allocations_insert_project_admin_or_sysadmin on public.allocations
  for insert to authenticated
  with check (private.is_project_admin(project_id) or private.is_sysadmin());

-- A team lead may adjust the allocation of a member they lead, on a project the lead is in.
create policy allocations_update_admin_lead_or_sysadmin on public.allocations
  for update to authenticated
  using (
    private.is_project_admin(project_id)
    or private.is_sysadmin()
    or (private.is_project_member(project_id) and private.is_team_lead_of(user_id))
  )
  with check (
    private.is_project_admin(project_id)
    or private.is_sysadmin()
    or (private.is_project_member(project_id) and private.is_team_lead_of(user_id))
  );

create policy allocations_delete_project_admin_or_sysadmin on public.allocations
  for delete to authenticated
  using (private.is_project_admin(project_id) or private.is_sysadmin());

-- An allocation must belong to a project member. Leads may only change percent and dates.
-- SECURITY DEFINER so the membership check sees rows the caller's RLS might hide.
create or replace function private.guard_allocation_write()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.project_members pm
    where pm.project_id = new.project_id and pm.user_id = new.user_id
  ) then
    raise exception 'the person must be a member of the project before they can be allocated'
      using errcode = '23514';
  end if;

  if tg_op = 'UPDATE'
     and (new.user_id, new.project_id) is distinct from (old.user_id, old.project_id)
     and (select auth.uid()) is not null
     and not private.is_sysadmin()
     and not (private.is_project_admin(old.project_id) and private.is_project_admin(new.project_id)) then
    raise exception 'only project administrators can move an allocation to another person or project'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger allocations_guard_write
  before insert or update on public.allocations
  for each row execute function private.guard_allocation_write();

-- ---------------------------------------------------------------------------
-- leave (FR-TEAM-03; NFR-07: no reason column)
-- Visible to self, teammates, lead and PM. Entered by the lead or the PM.
-- ---------------------------------------------------------------------------
create policy leave_select_viewers on public.leave
  for select to authenticated
  using (private.can_view_user(user_id));

create policy leave_insert_lead_pm_or_sysadmin on public.leave
  for insert to authenticated
  with check (
    private.is_team_lead_of(user_id) or private.is_pm_of_user(user_id) or private.is_sysadmin()
  );

create policy leave_update_lead_pm_or_sysadmin on public.leave
  for update to authenticated
  using (private.is_team_lead_of(user_id) or private.is_pm_of_user(user_id) or private.is_sysadmin())
  with check (
    private.is_team_lead_of(user_id) or private.is_pm_of_user(user_id) or private.is_sysadmin()
  );

create policy leave_delete_lead_pm_or_sysadmin on public.leave
  for delete to authenticated
  using (private.is_team_lead_of(user_id) or private.is_pm_of_user(user_id) or private.is_sysadmin());

-- ---------------------------------------------------------------------------
-- non_project_time: visible like leave, written by the person themselves
-- ---------------------------------------------------------------------------
create policy non_project_time_select_viewers on public.non_project_time
  for select to authenticated
  using (private.can_view_user(user_id));

create policy non_project_time_insert_self_or_sysadmin on public.non_project_time
  for insert to authenticated
  with check (user_id = (select auth.uid()) or private.is_sysadmin());

create policy non_project_time_update_self_or_sysadmin on public.non_project_time
  for update to authenticated
  using (user_id = (select auth.uid()) or private.is_sysadmin())
  with check (user_id = (select auth.uid()) or private.is_sysadmin());

create policy non_project_time_delete_self_or_sysadmin on public.non_project_time
  for delete to authenticated
  using (user_id = (select auth.uid()) or private.is_sysadmin());

-- ---------------------------------------------------------------------------
-- holidays: reference data, maintained by system admins (data loading is FR-TEAM-04, S)
-- ---------------------------------------------------------------------------
create policy holidays_select_authenticated on public.holidays
  for select to authenticated
  using (true);

create policy holidays_insert_sysadmin on public.holidays
  for insert to authenticated
  with check (private.is_sysadmin());

create policy holidays_update_sysadmin on public.holidays
  for update to authenticated
  using (private.is_sysadmin())
  with check (private.is_sysadmin());

create policy holidays_delete_sysadmin on public.holidays
  for delete to authenticated
  using (private.is_sysadmin());

-- ---------------------------------------------------------------------------
-- audit_log: read by system admins only; written by triggers (NFR-06)
-- ---------------------------------------------------------------------------
create policy audit_log_select_sysadmin on public.audit_log
  for select to authenticated
  using (private.is_sysadmin());

create or replace function private.audit_row_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_detail jsonb;
begin
  if tg_table_name = 'profiles' then
    -- Record only the role change, not the rest of the person's profile.
    v_detail := jsonb_build_object(
      'before', jsonb_build_object('global_role', old.global_role),
      'after', jsonb_build_object('global_role', new.global_role)
    );
  else
    v_detail := jsonb_build_object(
      'before', case when tg_op = 'INSERT' then null else to_jsonb(old) end,
      'after', case when tg_op = 'DELETE' then null else to_jsonb(new) end
    );
  end if;

  insert into public.audit_log (actor_id, action, entity, entity_id, detail)
  values (
    (select auth.uid()),
    lower(tg_op),
    tg_table_name,
    coalesce(
      v_row ->> 'id',
      concat_ws(':', v_row ->> 'project_id', v_row ->> 'team_id', v_row ->> 'user_id')
    ),
    v_detail
  );

  return null;
end;
$$;

revoke execute on function private.audit_row_change() from public, anon, authenticated;
revoke execute on function private.guard_allocation_write() from public, anon, authenticated;
revoke execute on function private.guard_team_member_update() from public, anon;
grant execute on function private.guard_team_member_update() to authenticated, service_role;

create trigger allocations_audit
  after insert or update or delete on public.allocations
  for each row execute function private.audit_row_change();

create trigger leave_audit
  after insert or update or delete on public.leave
  for each row execute function private.audit_row_change();

create trigger project_members_audit
  after insert or update or delete on public.project_members
  for each row execute function private.audit_row_change();

create trigger team_leads_audit
  after insert or delete on public.team_leads
  for each row execute function private.audit_row_change();

create trigger team_members_audit
  after insert or update or delete on public.team_members
  for each row execute function private.audit_row_change();

create trigger profiles_role_audit
  after update of global_role on public.profiles
  for each row
  when (old.global_role is distinct from new.global_role)
  execute function private.audit_row_change();

-- ---------------------------------------------------------------------------
-- RPC: company directory for people who assign others (member and lead pickers)
-- ---------------------------------------------------------------------------
create or replace function private.user_directory()
returns table (id uuid, name text, email text)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.name, p.email
  from public.profiles p
  where private.can_browse_directory()
  order by p.name;
$$;

create or replace function public.user_directory()
returns table (id uuid, name text, email text)
language sql stable security invoker set search_path = ''
as $$
  select d.id, d.name, d.email from private.user_directory() d;
$$;

-- ---------------------------------------------------------------------------
-- RPC: allocation intervals across ALL projects for people the caller may view (section 4.4).
-- Returns percent and dates only, never the project, so a PM can flag total allocation over
-- 100% (FR-TEAM-02) without seeing projects they are not in (NFR-08).
-- ---------------------------------------------------------------------------
create or replace function private.allocation_intervals(p_user_ids uuid[])
returns table (user_id uuid, percent numeric, from_date date, to_date date)
language sql stable security definer set search_path = ''
as $$
  select a.user_id, a.percent, a.from_date, a.to_date
  from public.allocations a
  where a.user_id = any (p_user_ids)
    and private.can_view_user(a.user_id)
  order by a.user_id, a.from_date;
$$;

create or replace function public.allocation_intervals(p_user_ids uuid[])
returns table (user_id uuid, percent numeric, from_date date, to_date date)
language sql stable security invoker set search_path = ''
as $$
  select i.user_id, i.percent, i.from_date, i.to_date
  from private.allocation_intervals(p_user_ids) i;
$$;

revoke execute on function private.user_directory() from public, anon;
revoke execute on function private.allocation_intervals(uuid[]) from public, anon;
revoke execute on function public.user_directory() from public, anon;
revoke execute on function public.allocation_intervals(uuid[]) from public, anon;
grant execute on function private.user_directory() to authenticated, service_role;
grant execute on function private.allocation_intervals(uuid[]) to authenticated, service_role;
grant execute on function public.user_directory() to authenticated, service_role;
grant execute on function public.allocation_intervals(uuid[]) to authenticated, service_role;
