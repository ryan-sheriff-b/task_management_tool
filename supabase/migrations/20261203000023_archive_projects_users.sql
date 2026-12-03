-- Archive projects and people (FR-TEAM-01, FR-TEAM-02, FR-PROJ-01, NFR-06).
-- Archiving keeps everything that exists (tasks, history, done work, audit) and stops new work:
--
-- Archived PROJECT (projects.archived_at set; system admins only, reversible):
--   * its tasks are frozen: no new tasks, no edits, no reassignment, no phase/status changes,
--     no blockers (the blocker trigger updates the task, which the freeze refuses);
--   * no members can be added, changed or removed; no standups can be started;
--   * its settings cannot change until it is restored (only archived_at may change);
--   * its open tasks no longer count toward anyone's load (availability_inputs, planned limit).
-- Archived PERSON (profiles.archived_at set; system admins only, reversible; not a system admin):
--   * cannot be assigned tasks or added to projects (directory and pickers hide them);
--   * on archive they leave every active project: migration 0022 then unassigns their open
--     tasks there (history records the admin as actor); done tasks keep their assignee;
--   * memberships of archived projects stay (those projects are frozen);
--   * restoring does not re-add memberships: a Lead adds them back.
-- Each archive / restore writes an audit_log row ('archive' / 'restore').
-- As in the other guards, calls without a JWT (service role, seed, cascades) are not restricted.

alter table public.projects add column archived_at timestamptz;
alter table public.profiles add column archived_at timestamptz;

create index projects_archived_idx on public.projects (archived_at) where archived_at is not null;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function private.is_project_archived(p_project_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.archived_at is not null from public.projects p where p.id = p_project_id), false);
$$;

create or replace function private.is_user_archived(p_user_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.archived_at is not null from public.profiles p where p.id = p_user_id), false);
$$;

revoke execute on function private.is_project_archived(uuid) from public, anon;
revoke execute on function private.is_user_archived(uuid) from public, anon;
grant execute on function private.is_project_archived(uuid) to authenticated, service_role;
grant execute on function private.is_user_archived(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Projects: only system admins archive / restore; an archived project is read-only.
-- ---------------------------------------------------------------------------
create or replace function private.guard_project_archive()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    return new;
  end if;
  if new.archived_at is distinct from old.archived_at and not private.is_sysadmin() then
    raise exception 'only system administrators can archive or restore a project' using errcode = '42501';
  end if;
  if old.archived_at is not null and new.archived_at is not null
     and (to_jsonb(new) - 'archived_at') is distinct from (to_jsonb(old) - 'archived_at') then
    raise exception 'this project is archived; restore it first' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger projects_guard_archive
  before update on public.projects
  for each row execute function private.guard_project_archive();

-- ---------------------------------------------------------------------------
-- People: only system admins archive / restore; not yourself, not a system admin.
-- ---------------------------------------------------------------------------
create or replace function private.guard_profile_archive()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if (select auth.uid()) is null or new.archived_at is not distinct from old.archived_at then
    return new;
  end if;
  if not private.is_sysadmin() then
    raise exception 'only system administrators can archive or restore a person' using errcode = '42501';
  end if;
  if new.archived_at is not null and new.id = (select auth.uid()) then
    raise exception 'you cannot archive yourself' using errcode = '42501';
  end if;
  if new.archived_at is not null and new.global_role = 'system_admin' then
    raise exception 'a system administrator cannot be archived; change their role first' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger profiles_guard_archive
  before update on public.profiles
  for each row execute function private.guard_profile_archive();

-- Archiving a person removes them from every active project (0022 unassigns their open tasks).
-- Runs as the caller (a system admin), so RLS, the work_items guard and history all apply.
create or replace function private.leave_projects_on_archive()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  delete from public.project_members pm
   using public.projects p
   where pm.user_id = new.id
     and p.id = pm.project_id
     and p.archived_at is null;
  return null;
end;
$$;

create trigger profiles_leave_projects_on_archive
  after update of archived_at on public.profiles
  for each row
  when (old.archived_at is null and new.archived_at is not null)
  execute function private.leave_projects_on_archive();

-- ---------------------------------------------------------------------------
-- Audit: one row per archive / restore of a project or a person.
-- ---------------------------------------------------------------------------
create or replace function private.audit_archive()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.audit_log (actor_id, action, entity, entity_id, detail)
  values (
    (select auth.uid()),
    case when new.archived_at is null then 'restore' else 'archive' end,
    tg_table_name,
    new.id::text,
    jsonb_build_object('before', old.archived_at, 'after', new.archived_at)
  );
  return null;
end;
$$;

revoke execute on function private.audit_archive() from public, anon, authenticated;

create trigger projects_audit_archive
  after update of archived_at on public.projects
  for each row
  when (old.archived_at is distinct from new.archived_at)
  execute function private.audit_archive();

create trigger profiles_audit_archive
  after update of archived_at on public.profiles
  for each row
  when (old.archived_at is distinct from new.archived_at)
  execute function private.audit_archive();

-- ---------------------------------------------------------------------------
-- Work items: frozen in archived projects; archived people cannot be assigned.
-- ---------------------------------------------------------------------------
create or replace function private.guard_item_archive()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    return new;
  end if;
  if private.is_project_archived(new.project_id) then
    -- Resolving an existing blocker only flips is_blocked (blockers trigger); allow that so old
    -- blockers can still be closed. Everything else on the task is frozen.
    if tg_op = 'UPDATE'
       and (to_jsonb(new) - 'is_blocked' - 'updated_at') = (to_jsonb(old) - 'is_blocked' - 'updated_at') then
      return new;
    end if;
    raise exception 'this project is archived; restore it first' using errcode = '42501';
  end if;
  if new.assignee_id is not null
     and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id)
     and private.is_user_archived(new.assignee_id) then
    raise exception 'that person is archived and cannot be assigned tasks' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger work_items_guard_archive
  before insert or update on public.work_items
  for each row execute function private.guard_item_archive();

-- ---------------------------------------------------------------------------
-- Project members: no changes in archived projects; archived people cannot be added.
-- ---------------------------------------------------------------------------
create or replace function private.guard_member_archive()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  v_project uuid := case when tg_op = 'DELETE' then old.project_id else new.project_id end;
begin
  if (select auth.uid()) is null then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if private.is_project_archived(v_project) then
    raise exception 'this project is archived; restore it first' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' and private.is_user_archived(new.user_id) then
    raise exception 'that person is archived and cannot be added to a project' using errcode = '23514';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger project_members_guard_archive
  before insert or update or delete on public.project_members
  for each row execute function private.guard_member_archive();

-- ---------------------------------------------------------------------------
-- Standups: none can be started for an archived project.
-- ---------------------------------------------------------------------------
create or replace function private.guard_standup_archive()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and new.project_id is not null
     and private.is_project_archived(new.project_id) then
    raise exception 'this project is archived; restore it first' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger standup_sessions_guard_archive
  before insert on public.standup_sessions
  for each row execute function private.guard_standup_archive();

-- ---------------------------------------------------------------------------
-- Blockers: no new blockers on tasks of an archived project (existing ones can be resolved).
-- ---------------------------------------------------------------------------
create or replace function private.guard_blocker_archive()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and exists (
    select 1 from public.work_items w
    where w.id = new.work_item_id and private.is_project_archived(w.project_id)
  ) then
    raise exception 'this project is archived; restore it first' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger blockers_guard_archive
  before insert on public.blockers
  for each row execute function private.guard_blocker_archive();

revoke execute on function private.guard_blocker_archive() from public, anon;
revoke execute on function private.guard_project_archive() from public, anon;
revoke execute on function private.guard_profile_archive() from public, anon;
revoke execute on function private.leave_projects_on_archive() from public, anon;
revoke execute on function private.guard_item_archive() from public, anon;
revoke execute on function private.guard_member_archive() from public, anon;
revoke execute on function private.guard_standup_archive() from public, anon;

-- ---------------------------------------------------------------------------
-- Directory (member and lead pickers): archived people are hidden.
-- ---------------------------------------------------------------------------
create or replace function private.user_directory()
returns table (id uuid, name text, email text)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.name, p.email
  from public.profiles p
  where private.can_browse_directory()
    and p.archived_at is null
  order by p.name;
$$;

-- ---------------------------------------------------------------------------
-- Availability inputs (as 0016): tasks of archived projects no longer count toward load.
-- ---------------------------------------------------------------------------
create or replace function private.availability_inputs(p_user_ids uuid[], p_from date, p_to date)
returns table (user_id uuid, data jsonb)
language sql stable security definer set search_path = ''
as $$
  select
    p.id as user_id,
    jsonb_build_object(
      'hours_per_day', p.hours_per_day,
      'location', p.location,
      'timezone', p.timezone,
      'today', private.user_today(p.id),
      'leave', coalesce((
        select jsonb_agg(jsonb_build_object('date', l.date, 'portion', l.portion) order by l.date)
        from public.leave l
        where l.user_id = p.id and l.date between p_from and p_to
      ), '[]'::jsonb),
      'non_project', coalesce((
        select jsonb_agg(jsonb_build_object('date', n.date, 'weekday', n.weekday, 'hours', n.hours))
        from public.non_project_time n
        where n.user_id = p.id
          and (n.weekday is not null or n.date between p_from and p_to)
      ), '[]'::jsonb),
      'holidays', coalesce((
        select jsonb_agg(h.date order by h.date)
        from public.holidays h
        where h.location = p.location and h.date between p_from and p_to
      ), '[]'::jsonb),
      -- Open items that count toward load (stages 2-7, active projects), numbers only for hidden projects.
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', case when private.can_view_project(w.project_id) then w.id end,
          'project_id', case when private.can_view_project(w.project_id) then w.project_id end,
          'label', case when private.can_view_project(w.project_id) then pr.name else pr.client_code end,
          'stage', w.stage,
          'status', w.status,
          'remaining_h', w.remaining_h,
          'estimate_h', w.estimate_h,
          'default_estimate_h', pr.default_estimate_h,
          'due_date', w.due_date,
          'picked_today', w.id = any (coalesce(du.today_item_ids, '{}'))
        ))
        from public.work_items w
        join public.projects pr on pr.id = w.project_id
        left join public.daily_updates du
          on du.user_id = p.id and du.date = private.user_today(p.id)
        where w.assignee_id = p.id
          and w.stage between 2 and 7
          and w.status <> 'done'
          and pr.archived_at is null
      ), '[]'::jsonb),
      'has_update_today', exists (
        select 1 from public.daily_updates du
        where du.user_id = p.id and du.date = private.user_today(p.id)
      )
    ) as data
  from public.profiles p
  where p.id = any (p_user_ids)
    and private.can_view_user(p.id)
    and p_to >= p_from
    and p_to - p_from <= 92;
$$;
