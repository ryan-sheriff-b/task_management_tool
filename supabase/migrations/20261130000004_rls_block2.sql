-- RLS for the remaining Block 2 tables, extra helpers, work-item and profile guards, audit triggers.
-- Source: PHASE1_PLAN.md sections 3, 4.1-4.3, 4.5 and 9.
-- Tables: profiles (UPDATE), allocations, teams, team_leads, team_members, leave, non_project_time,
-- holidays, work_items, item_events, daily_updates, blockers, standup_sessions, audit_log.

-- ---------------------------------------------------------------------------
-- Helpers (SECURITY DEFINER, stable, fixed search_path; called from policies)
-- ---------------------------------------------------------------------------
create or replace function private.is_team_member(tid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.team_members tm
    where tm.team_id = tid
      and tm.user_id = (select auth.uid())
  );
$$;

create or replace function private.is_team_lead(tid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.team_leads tl
    where tl.team_id = tid
      and tl.user_id = (select auth.uid())
  );
$$;

create or replace function private.is_any_project_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.project_members pm
    where pm.user_id = (select auth.uid())
      and pm.project_role = 'admin'
  );
$$;

-- Who may enter or change allocation, leave, hours and location for uid (FR-TEAM-03, RACI).
create or replace function private.can_manage_user(uid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_sysadmin()
    or private.is_team_lead_of(uid)
    or private.is_pm_of_user(uid);
$$;

-- Member or lead of the team, sysadmin, or PM of any member of the team.
create or replace function private.can_view_team(tid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_team_member(tid)
    or private.is_team_lead(tid)
    or private.is_sysadmin()
    or exists (
      select 1
      from public.team_members tm
      where tm.team_id = tid
        and private.is_pm_of_user(tm.user_id)
    );
$$;

revoke execute on function private.is_team_member(uuid) from public, anon;
revoke execute on function private.is_team_lead(uuid) from public, anon;
revoke execute on function private.is_any_project_admin() from public, anon;
revoke execute on function private.can_manage_user(uuid) from public, anon;
revoke execute on function private.can_view_team(uuid) from public, anon;

grant execute on function private.is_team_member(uuid) to authenticated, service_role;
grant execute on function private.is_team_lead(uuid) to authenticated, service_role;
grant execute on function private.is_any_project_admin() to authenticated, service_role;
grant execute on function private.can_manage_user(uuid) to authenticated, service_role;
grant execute on function private.can_view_team(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- profiles: managers may change hours and location; email and id are immutable via the API
-- ---------------------------------------------------------------------------
create policy profiles_update_sysadmin on public.profiles
  for update to authenticated
  using (private.is_sysadmin())
  with check (private.is_sysadmin());

create policy profiles_update_lead_or_pm on public.profiles
  for update to authenticated
  using (private.can_manage_user(id))
  with check (private.can_manage_user(id));

-- auth.uid() is null for the service role and seed scripts, which may change anything.
create or replace function private.guard_profile_update()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    return new;
  end if;

  if new.id is distinct from old.id or new.email is distinct from old.email then
    raise exception 'profile id and email cannot be changed'
      using errcode = '42501';
  end if;

  if new.global_role is distinct from old.global_role
     and not private.is_sysadmin() then
    raise exception 'only system administrators can change a global role'
      using errcode = '42501';
  end if;

  if (new.hours_per_day is distinct from old.hours_per_day
      or new.location is distinct from old.location)
     and not private.can_manage_user(old.id) then
    raise exception 'only a team lead, project admin or system administrator can change hours or location'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- allocations (FR-TEAM-02): project admins, sysadmins, and leads who are in the project
-- ---------------------------------------------------------------------------
create policy allocations_select_self_teammate_or_project on public.allocations
  for select to authenticated
  using (private.can_view_user(user_id) or private.is_project_member(project_id));

create policy allocations_insert_managers on public.allocations
  for insert to authenticated
  with check (
    private.is_project_admin(project_id)
    or private.is_sysadmin()
    or (private.is_team_lead_of(user_id) and private.is_project_member(project_id))
  );

create policy allocations_update_managers on public.allocations
  for update to authenticated
  using (
    private.is_project_admin(project_id)
    or private.is_sysadmin()
    or (private.is_team_lead_of(user_id) and private.is_project_member(project_id))
  )
  with check (
    private.is_project_admin(project_id)
    or private.is_sysadmin()
    or (private.is_team_lead_of(user_id) and private.is_project_member(project_id))
  );

create policy allocations_delete_managers on public.allocations
  for delete to authenticated
  using (
    private.is_project_admin(project_id)
    or private.is_sysadmin()
    or (private.is_team_lead_of(user_id) and private.is_project_member(project_id))
  );

-- ---------------------------------------------------------------------------
-- teams, team_leads, team_members
-- ---------------------------------------------------------------------------
create policy teams_select_visible on public.teams
  for select to authenticated
  using (private.can_view_team(id));

create policy teams_insert_sysadmin_or_pm on public.teams
  for insert to authenticated
  with check (private.is_sysadmin() or private.is_any_project_admin());

create policy teams_update_lead_or_sysadmin on public.teams
  for update to authenticated
  using (private.is_team_lead(id) or private.is_sysadmin())
  with check (private.is_team_lead(id) or private.is_sysadmin());

create policy teams_delete_sysadmin on public.teams
  for delete to authenticated
  using (private.is_sysadmin());

create policy team_leads_select_visible on public.team_leads
  for select to authenticated
  using (private.can_view_team(team_id));

create policy team_leads_insert_sysadmin_or_pm on public.team_leads
  for insert to authenticated
  with check (private.is_sysadmin() or private.is_any_project_admin());

create policy team_leads_delete_sysadmin_or_pm on public.team_leads
  for delete to authenticated
  using (private.is_sysadmin() or private.is_any_project_admin());

create policy team_members_select_visible on public.team_members
  for select to authenticated
  using (private.can_view_team(team_id));

create policy team_members_insert_managers on public.team_members
  for insert to authenticated
  with check (
    private.is_sysadmin() or private.is_any_project_admin() or private.is_team_lead(team_id)
  );

create policy team_members_update_managers on public.team_members
  for update to authenticated
  using (
    private.is_sysadmin() or private.is_any_project_admin() or private.is_team_lead(team_id)
  )
  with check (
    private.is_sysadmin() or private.is_any_project_admin() or private.is_team_lead(team_id)
  );

create policy team_members_delete_managers on public.team_members
  for delete to authenticated
  using (
    private.is_sysadmin() or private.is_any_project_admin() or private.is_team_lead(team_id)
  );

-- FR-TEAM-06: a member's lead must be a lead of that same team.
create or replace function private.guard_team_member_lead()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.lead_id is not null and not exists (
    select 1
    from public.team_leads tl
    where tl.team_id = new.team_id
      and tl.user_id = new.lead_id
  ) then
    raise exception 'lead_id must be a lead of the same team'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke execute on function private.guard_team_member_lead() from public, anon, authenticated;

create trigger team_members_guard_lead
  before insert or update of lead_id, team_id on public.team_members
  for each row execute function private.guard_team_member_lead();

-- ---------------------------------------------------------------------------
-- leave (FR-TEAM-03: lead or PM enters leave; no reason column, NFR-07)
-- ---------------------------------------------------------------------------
create policy leave_select_visible on public.leave
  for select to authenticated
  using (private.can_view_user(user_id));

create policy leave_insert_managers on public.leave
  for insert to authenticated
  with check (private.can_manage_user(user_id));

create policy leave_update_managers on public.leave
  for update to authenticated
  using (private.can_manage_user(user_id))
  with check (private.can_manage_user(user_id));

create policy leave_delete_managers on public.leave
  for delete to authenticated
  using (private.can_manage_user(user_id));

-- ---------------------------------------------------------------------------
-- non_project_time (FR-TEAM-05: members log their own; managers may log for others)
-- ---------------------------------------------------------------------------
create policy non_project_time_select_visible on public.non_project_time
  for select to authenticated
  using (private.can_view_user(user_id));

create policy non_project_time_insert_self_or_manager on public.non_project_time
  for insert to authenticated
  with check (user_id = (select auth.uid()) or private.can_manage_user(user_id));

create policy non_project_time_update_self_or_manager on public.non_project_time
  for update to authenticated
  using (user_id = (select auth.uid()) or private.can_manage_user(user_id))
  with check (user_id = (select auth.uid()) or private.can_manage_user(user_id));

create policy non_project_time_delete_self_or_manager on public.non_project_time
  for delete to authenticated
  using (user_id = (select auth.uid()) or private.can_manage_user(user_id));

-- ---------------------------------------------------------------------------
-- holidays: everyone reads, system admins write (FR-TEAM-04 data loading is S)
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
-- work_items: no delete policy, so nobody can delete (the API deletes zero rows)
-- ---------------------------------------------------------------------------
create policy work_items_select_project_member on public.work_items
  for select to authenticated
  using (private.is_project_member(project_id) or private.is_sysadmin());

create policy work_items_insert_project_admin on public.work_items
  for insert to authenticated
  with check (private.is_project_admin(project_id) or private.is_sysadmin());

create policy work_items_update_editor on public.work_items
  for update to authenticated
  using (private.can_edit_item(project_id, assignee_id))
  with check (
    private.can_edit_item(project_id, assignee_id)
    and (private.is_project_member(project_id) or private.is_sysadmin())
  );

-- Reassignment, re-keying and the blocked flag are controlled here. project_id never changes.
create or replace function private.guard_work_item_update()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if new.project_id is distinct from old.project_id then
    raise exception 'work item project cannot be changed'
      using errcode = '42501';
  end if;

  if new.stage is distinct from old.stage then
    new.stage_since := now();
  end if;

  -- Service role and seed scripts (no JWT) are trusted.
  if (select auth.uid()) is null then
    return new;
  end if;

  if new.is_blocked is distinct from old.is_blocked then
    raise exception 'the blocked flag is managed by blockers'
      using errcode = '42501';
  end if;

  if (new.assignee_id is distinct from old.assignee_id
      or new.key is distinct from old.key
      or new.created_by is distinct from old.created_by
      or new.created_at is distinct from old.created_at)
     and not (
       private.is_sysadmin()
       or private.is_project_admin(old.project_id)
       or private.is_team_lead_of(old.assignee_id)
     ) then
    raise exception 'only a team lead or project administrator can reassign or re-key a work item'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke execute on function private.guard_work_item_update() from public, anon, authenticated;

create trigger work_items_guard_update
  before update on public.work_items
  for each row execute function private.guard_work_item_update();

-- ---------------------------------------------------------------------------
-- item_events: append-only. Authenticated users may only add timeline comments.
-- ---------------------------------------------------------------------------
create policy item_events_select_item_visible on public.item_events
  for select to authenticated
  using (
    exists (
      select 1
      from public.work_items w
      where w.id = item_events.work_item_id
        and (private.is_project_member(w.project_id) or private.is_sysadmin())
    )
  );

create policy item_events_insert_comment_editor on public.item_events
  for insert to authenticated
  with check (
    event_type = 'comment'
    and actor_id = (select auth.uid())
    and exists (
      select 1
      from public.work_items w
      where w.id = item_events.work_item_id
        and private.can_edit_item(w.project_id, w.assignee_id)
    )
  );

-- ---------------------------------------------------------------------------
-- daily_updates: own rows only
-- ---------------------------------------------------------------------------
create policy daily_updates_select_visible on public.daily_updates
  for select to authenticated
  using (private.can_view_user(user_id));

create policy daily_updates_insert_own on public.daily_updates
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy daily_updates_update_own on public.daily_updates
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- blockers (FR-BLK-01): visible and raisable where the item is visible
-- ---------------------------------------------------------------------------
create policy blockers_select_item_visible on public.blockers
  for select to authenticated
  using (
    exists (
      select 1
      from public.work_items w
      where w.id = blockers.work_item_id
        and (private.is_project_member(w.project_id) or private.is_sysadmin())
    )
  );

create policy blockers_insert_item_visible on public.blockers
  for insert to authenticated
  with check (
    raised_by = (select auth.uid())
    and exists (
      select 1
      from public.work_items w
      where w.id = blockers.work_item_id
        and (private.is_project_member(w.project_id) or private.is_sysadmin())
    )
  );

create policy blockers_update_owner_raiser_editor_lead on public.blockers
  for update to authenticated
  using (
    owner_id = (select auth.uid())
    or raised_by = (select auth.uid())
    or exists (
      select 1
      from public.work_items w
      where w.id = blockers.work_item_id
        and private.can_edit_item(w.project_id, w.assignee_id)
    )
    or private.is_team_lead_of(owner_id)
  )
  with check (
    owner_id = (select auth.uid())
    or raised_by = (select auth.uid())
    or exists (
      select 1
      from public.work_items w
      where w.id = blockers.work_item_id
        and private.can_edit_item(w.project_id, w.assignee_id)
    )
    or private.is_team_lead_of(owner_id)
  );

-- ---------------------------------------------------------------------------
-- standup_sessions
-- ---------------------------------------------------------------------------
create policy standup_sessions_select_team on public.standup_sessions
  for select to authenticated
  using (private.can_view_team(team_id));

create policy standup_sessions_insert_lead_or_admin on public.standup_sessions
  for insert to authenticated
  with check (
    private.is_team_lead(team_id) or private.is_sysadmin() or private.is_any_project_admin()
  );

create policy standup_sessions_update_starter_or_lead on public.standup_sessions
  for update to authenticated
  using (created_by = (select auth.uid()) or private.is_team_lead(team_id))
  with check (created_by = (select auth.uid()) or private.is_team_lead(team_id));

-- ---------------------------------------------------------------------------
-- audit_log: system admins read; triggers write (no insert grant for authenticated)
-- ---------------------------------------------------------------------------
create policy audit_log_select_sysadmin on public.audit_log
  for select to authenticated
  using (private.is_sysadmin());

-- ---------------------------------------------------------------------------
-- Audit trail (NFR-06). One generic trigger function, run as the owner so it can always write.
-- ---------------------------------------------------------------------------
create or replace function private.write_audit()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
begin
  insert into public.audit_log (actor_id, action, entity, entity_id, detail)
  values (
    (select auth.uid()),
    lower(tg_op),
    tg_table_name,
    -- Tables without an id column use their composite key. Leave rows never carry a reason (NFR-07).
    coalesce(v_row ->> 'id', concat_ws(':', v_row ->> 'team_id', v_row ->> 'project_id', v_row ->> 'user_id')),
    jsonb_build_object('old', v_old, 'new', v_new)
  );
  return null;
end;
$$;

revoke execute on function private.write_audit() from public, anon, authenticated;

create trigger allocations_write_audit
  after insert or update or delete on public.allocations
  for each row execute function private.write_audit();

create trigger leave_write_audit
  after insert or update or delete on public.leave
  for each row execute function private.write_audit();

create trigger project_members_write_audit
  after insert or update or delete on public.project_members
  for each row execute function private.write_audit();

create trigger team_leads_write_audit
  after insert or update or delete on public.team_leads
  for each row execute function private.write_audit();

create trigger team_members_write_audit
  after insert or update or delete on public.team_members
  for each row execute function private.write_audit();

create trigger profiles_global_role_write_audit
  after update of global_role on public.profiles
  for each row
  when (old.global_role is distinct from new.global_role)
  execute function private.write_audit();

-- ---------------------------------------------------------------------------
-- Defensive: no table privileges for anon, including tables created by later migrations.
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon;
