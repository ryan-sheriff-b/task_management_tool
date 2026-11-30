-- Work items, history, blockers, daily updates and standup sessions (Phase 1, Blocks 3 and 6).
-- Source: PHASE1_PLAN.md sections 4.2 and 4.3.
-- Requirements: FR-ITEM-01/02/03, FR-HIST-01/02/04, FR-SDLC-01..05, FR-UPD-01/03, FR-BLK-01/02,
-- FR-STD-01..07, NFR-02, NFR-06.
-- History rows (item_events) are written ONLY by the triggers here, except timeline comments.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function private.can_view_project(p_project_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_project_member(p_project_id) or private.is_sysadmin();
$$;

create or replace function private.can_view_item_id(p_item_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.work_items w
    where w.id = p_item_id and private.can_view_project(w.project_id)
  );
$$;

create or replace function private.can_edit_item_id(p_item_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.work_items w
    where w.id = p_item_id and private.can_edit_item(w.project_id, w.assignee_id)
  );
$$;

-- May change anything a lead or PM may change on the item (not only stage/hours/due).
create or replace function private.can_manage_item(p_project_id uuid, p_assignee_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    private.is_sysadmin()
    or private.is_project_admin(p_project_id)
    or (private.is_project_member(p_project_id) and private.is_team_lead_of(p_assignee_id)),
    false
  );
$$;

-- Today's date for a person, in their own time zone.
create or replace function private.user_today(p_user_id uuid)
returns date
language sql stable security definer set search_path = ''
as $$
  select (now() at time zone coalesce(
    (select p.timezone from public.profiles p where p.id = p_user_id),
    'Asia/Kolkata'
  ))::date;
$$;

revoke execute on function private.can_view_project(uuid) from public, anon;
revoke execute on function private.can_view_item_id(uuid) from public, anon;
revoke execute on function private.can_edit_item_id(uuid) from public, anon;
revoke execute on function private.can_manage_item(uuid, uuid) from public, anon;
revoke execute on function private.user_today(uuid) from public, anon;
grant execute on function private.can_view_project(uuid) to authenticated, service_role;
grant execute on function private.can_view_item_id(uuid) to authenticated, service_role;
grant execute on function private.can_edit_item_id(uuid) to authenticated, service_role;
grant execute on function private.can_manage_item(uuid, uuid) to authenticated, service_role;
grant execute on function private.user_today(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- work_items: RLS (no delete for anyone: close = stage 8)
-- ---------------------------------------------------------------------------
revoke delete on public.work_items from authenticated;

create policy work_items_select_project_member_or_sysadmin on public.work_items
  for select to authenticated
  using (private.can_view_project(project_id));

create policy work_items_insert_project_admin_or_sysadmin on public.work_items
  for insert to authenticated
  with check (private.is_project_admin(project_id) or private.is_sysadmin());

create policy work_items_update_can_edit on public.work_items
  for update to authenticated
  using (private.can_edit_item(project_id, assignee_id))
  with check (private.can_edit_item(project_id, assignee_id));

-- ---------------------------------------------------------------------------
-- work_items: BEFORE INSERT – key (PROJ-123), system columns, assignee membership
-- ---------------------------------------------------------------------------
create or replace function private.work_items_before_insert()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_key text;
  v_seq int;
begin
  update public.projects
     set item_seq = item_seq + 1
   where id = new.project_id
  returning key, item_seq into v_key, v_seq;

  if v_key is null then
    raise exception 'project not found' using errcode = '23503';
  end if;

  new.key := v_key || '-' || v_seq;
  new.is_blocked := false;
  new.updated_at := now();
  if (select auth.uid()) is null then
    -- Service role (seed, Phase 2 sync) may supply historical timestamps.
    new.stage_since := coalesce(new.stage_since, now());
    new.created_at := coalesce(new.created_at, now());
    new.closed_at := case when new.stage = 8 then coalesce(new.closed_at, now()) else null end;
  else
    new.stage_since := now();
    new.created_at := now();
    new.closed_at := case when new.stage = 8 then now() else null end;
    new.created_by := (select auth.uid());
    -- Rocketlane fields are written by the Phase 2 sync (service role) only.
    new.rocketlane_task_id := null;
    new.last_synced_at := null;
  end if;

  if new.assignee_id is not null and not exists (
    select 1 from public.project_members pm
    where pm.project_id = new.project_id and pm.user_id = new.assignee_id
  ) then
    raise exception 'the assignee must be a member of the project' using errcode = '23514';
  end if;

  return new;
end;
$$;

create trigger work_items_before_insert
  before insert on public.work_items
  for each row execute function private.work_items_before_insert();

-- ---------------------------------------------------------------------------
-- work_items: BEFORE UPDATE – guard (section 4.2) and stage bookkeeping (section 4.3 item 1)
-- Assignees who are not a lead/PM may change stage, remaining, estimate and due date only.
-- ---------------------------------------------------------------------------
create or replace function private.work_items_before_update()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  -- System-managed columns never change through a direct update.
  new.key := old.key;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.updated_at := now();

  -- is_blocked is maintained by the blockers trigger (nested, so depth > 1).
  if pg_trigger_depth() <= 1 then
    new.is_blocked := old.is_blocked;
  end if;

  if v_uid is not null then
    if not private.is_sysadmin() then
      new.rocketlane_task_id := old.rocketlane_task_id;
      new.last_synced_at := old.last_synced_at;

      if new.project_id is distinct from old.project_id then
        raise exception 'an item cannot be moved to another project' using errcode = '42501';
      end if;
    end if;

    if not private.can_manage_item(old.project_id, old.assignee_id)
       and (
         new.assignee_id is distinct from old.assignee_id
         or new.title is distinct from old.title
         or new.type is distinct from old.type
         or new.external_ref is distinct from old.external_ref
       ) then
      raise exception 'only a lead or project admin can reassign or rename an item' using errcode = '42501';
    end if;
  end if;

  if new.assignee_id is distinct from old.assignee_id and new.assignee_id is not null and not exists (
    select 1 from public.project_members pm
    where pm.project_id = new.project_id and pm.user_id = new.assignee_id
  ) then
    raise exception 'the assignee must be a member of the project' using errcode = '23514';
  end if;

  if new.stage is distinct from old.stage then
    new.stage_since := now();
    new.closed_at := case when new.stage = 8 then now() else null end;
    -- Closing an item leaves nothing to do.
    if new.stage = 8 then
      new.remaining_h := 0;
    end if;
  elsif v_uid is not null then
    new.stage_since := old.stage_since;
    new.closed_at := old.closed_at;
  end if;

  return new;
end;
$$;

create trigger work_items_before_update
  before update on public.work_items
  for each row execute function private.work_items_before_update();

-- ---------------------------------------------------------------------------
-- work_items: AFTER INSERT/UPDATE – history (FR-ITEM-03, FR-HIST-01/02/04)
-- One event per changed field group, actor = auth.uid().
-- ---------------------------------------------------------------------------
create or replace function private.work_items_history()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_id uuid := new.id;
begin
  if tg_op = 'INSERT' then
    insert into public.item_events (work_item_id, event_type, actor_id, after)
    values (v_id, 'created', v_actor, jsonb_build_object(
      'key', new.key, 'title', new.title, 'type', new.type, 'stage', new.stage,
      'assignee_id', new.assignee_id, 'estimate_h', new.estimate_h, 'due_date', new.due_date
    ));
    return null;
  end if;

  if new.stage is distinct from old.stage then
    insert into public.item_events (work_item_id, event_type, actor_id, before, after)
    values (
      v_id,
      case
        when new.stage = 8 then 'closed'::public.item_event_type
        when old.stage = 8 then 'reopened'::public.item_event_type
        else 'stage_changed'::public.item_event_type
      end,
      v_actor,
      jsonb_build_object('stage', old.stage),
      jsonb_build_object('stage', new.stage)
    );
  end if;

  if new.assignee_id is distinct from old.assignee_id then
    insert into public.item_events (work_item_id, event_type, actor_id, before, after)
    values (v_id, 'assignee_changed', v_actor,
      jsonb_build_object('assignee_id', old.assignee_id),
      jsonb_build_object('assignee_id', new.assignee_id));
  end if;

  if new.estimate_h is distinct from old.estimate_h then
    insert into public.item_events (work_item_id, event_type, actor_id, before, after)
    values (v_id, 'estimate_changed', v_actor,
      jsonb_build_object('estimate_h', old.estimate_h),
      jsonb_build_object('estimate_h', new.estimate_h));
  end if;

  -- Closing sets remaining to 0 automatically; the 'closed' event already covers that.
  if new.remaining_h is distinct from old.remaining_h and not (new.stage = 8 and old.stage <> 8) then
    insert into public.item_events (work_item_id, event_type, actor_id, before, after)
    values (v_id, 'remaining_changed', v_actor,
      jsonb_build_object('remaining_h', old.remaining_h),
      jsonb_build_object('remaining_h', new.remaining_h));
  end if;

  if new.due_date is distinct from old.due_date then
    insert into public.item_events (work_item_id, event_type, actor_id, before, after)
    values (v_id, 'due_changed', v_actor,
      jsonb_build_object('due_date', old.due_date),
      jsonb_build_object('due_date', new.due_date));
  end if;

  if new.title is distinct from old.title then
    insert into public.item_events (work_item_id, event_type, actor_id, before, after)
    values (v_id, 'title_changed', v_actor,
      jsonb_build_object('title', old.title),
      jsonb_build_object('title', new.title));
  end if;

  return null;
end;
$$;

create trigger work_items_history
  after insert or update on public.work_items
  for each row execute function private.work_items_history();

-- ---------------------------------------------------------------------------
-- item_events: read with the item; only comment rows may be inserted directly (FR-HIST-05)
-- ---------------------------------------------------------------------------
create policy item_events_select_item_viewers on public.item_events
  for select to authenticated
  using (private.can_view_item_id(work_item_id));

create policy item_events_insert_comment_by_editor on public.item_events
  for insert to authenticated
  with check (
    event_type = 'comment'
    and actor_id = (select auth.uid())
    and before is null
    and after is null
    and comment is not null
    and char_length(comment) between 1 and 2000
    and private.can_edit_item_id(work_item_id)
  );

-- A direct (non-trigger) insert cannot back-date an event.
create or replace function private.item_events_before_insert()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if pg_trigger_depth() <= 1 then
    new.at := now();
  end if;
  return new;
end;
$$;

create trigger item_events_before_insert
  before insert on public.item_events
  for each row execute function private.item_events_before_insert();

-- ---------------------------------------------------------------------------
-- blockers (FR-BLK-01/02): anyone who can see the item may raise one.
-- Resolve/edit: owner, raiser, lead of the assignee, project admin, system admin.
-- ---------------------------------------------------------------------------
create or replace function private.can_manage_blocker(p_work_item_id uuid, p_raised_by uuid, p_owner_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    p_raised_by = (select auth.uid())
    or p_owner_id = (select auth.uid())
    or exists (
      select 1 from public.work_items w
      where w.id = p_work_item_id
        and private.can_manage_item(w.project_id, w.assignee_id)
    ),
    false
  );
$$;

revoke execute on function private.can_manage_blocker(uuid, uuid, uuid) from public, anon;
grant execute on function private.can_manage_blocker(uuid, uuid, uuid) to authenticated, service_role;

revoke delete on public.blockers from authenticated;

create policy blockers_select_item_viewers on public.blockers
  for select to authenticated
  using (private.can_view_item_id(work_item_id));

create policy blockers_insert_item_viewers on public.blockers
  for insert to authenticated
  with check (private.can_view_item_id(work_item_id) and raised_by = (select auth.uid()));

create policy blockers_update_managers on public.blockers
  for update to authenticated
  using (private.can_manage_blocker(work_item_id, raised_by, owner_id))
  with check (private.can_view_item_id(work_item_id));

create or replace function private.blockers_before_write()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if (select auth.uid()) is not null then
      new.raised_by := (select auth.uid());
      new.raised_at := now();
    end if;
    new.resolved_at := null;
    new.note := null;
    return new;
  end if;

  new.work_item_id := old.work_item_id;
  new.raised_by := old.raised_by;
  new.raised_at := old.raised_at;

  if old.resolved_at is not null and new.resolved_at is null then
    raise exception 'a resolved blocker cannot be reopened; raise a new one' using errcode = '42501';
  end if;
  if old.resolved_at is null and new.resolved_at is not null then
    new.resolved_at := now();
  elsif old.resolved_at is not null then
    new.resolved_at := old.resolved_at;
  end if;
  return new;
end;
$$;

create trigger blockers_before_write
  before insert or update on public.blockers
  for each row execute function private.blockers_before_write();

-- Keeps work_items.is_blocked in step and writes blocker events (section 4.3 item 3).
create or replace function private.blockers_after_write()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.work_items w
     set is_blocked = exists (
       select 1 from public.blockers b
       where b.work_item_id = new.work_item_id and b.resolved_at is null
     )
   where w.id = new.work_item_id;

  if tg_op = 'INSERT' then
    insert into public.item_events (work_item_id, event_type, actor_id, after)
    values (new.work_item_id, 'blocker_raised', new.raised_by, jsonb_build_object(
      'blocker_id', new.id, 'category', new.category,
      'description', new.description, 'owner_id', new.owner_id
    ));
  elsif old.resolved_at is null and new.resolved_at is not null then
    insert into public.item_events (work_item_id, event_type, actor_id, before, after)
    values (new.work_item_id, 'blocker_resolved', (select auth.uid()),
      jsonb_build_object('blocker_id', new.id, 'description', new.description),
      jsonb_build_object('note', new.note));
  end if;

  return null;
end;
$$;

create trigger blockers_after_write
  after insert or update on public.blockers
  for each row execute function private.blockers_after_write();

-- ---------------------------------------------------------------------------
-- daily_updates (FR-UPD-01/03): visible to self, teammates, lead and PM; written by self, today only
-- ---------------------------------------------------------------------------
revoke delete on public.daily_updates from authenticated;

create policy daily_updates_select_viewers on public.daily_updates
  for select to authenticated
  using (private.can_view_user(user_id));

create policy daily_updates_insert_self_today on public.daily_updates
  for insert to authenticated
  with check (user_id = (select auth.uid()) and date = private.user_today(user_id));

create policy daily_updates_update_self_today on public.daily_updates
  for update to authenticated
  using (user_id = (select auth.uid()) and date = private.user_today(user_id))
  with check (user_id = (select auth.uid()) and date = private.user_today(user_id));

-- Today picks must be the person's own open items. Unknown or foreign ids are dropped.
create or replace function private.daily_updates_before_write()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.today_item_ids := coalesce((
    select array_agg(w.id order by array_position(new.today_item_ids, w.id))
    from public.work_items w
    where w.id = any (new.today_item_ids)
      and w.assignee_id = new.user_id
      and w.stage < 8
  ), '{}');
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.created_at := now();
  end if;
  return new;
end;
$$;

create trigger daily_updates_before_write
  before insert or update on public.daily_updates
  for each row execute function private.daily_updates_before_write();

-- picked_today events for newly picked items (section 4.3 item 4)
create or replace function private.daily_updates_history()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.item_events (work_item_id, event_type, actor_id, after)
  select picked.id, 'picked_today', new.user_id, jsonb_build_object('date', new.date)
  from unnest(new.today_item_ids) as picked(id)
  where tg_op = 'INSERT' or not (picked.id = any (old.today_item_ids));
  return null;
end;
$$;

create trigger daily_updates_history
  after insert or update on public.daily_updates
  for each row execute function private.daily_updates_history();

-- ---------------------------------------------------------------------------
-- standup_sessions (FR-STD-01..07): team sees; leads (or sysadmin) start; the starter updates
-- ---------------------------------------------------------------------------
revoke delete on public.standup_sessions from authenticated;

create policy standup_sessions_select_team on public.standup_sessions
  for select to authenticated
  using (private.is_team_member(team_id) or private.is_lead_of_team(team_id) or private.is_sysadmin());

create policy standup_sessions_insert_lead on public.standup_sessions
  for insert to authenticated
  with check (
    (private.is_lead_of_team(team_id) or private.is_sysadmin())
    and created_by = (select auth.uid())
  );

create policy standup_sessions_update_starter on public.standup_sessions
  for update to authenticated
  using (created_by = (select auth.uid()))
  with check (created_by = (select auth.uid()));

create or replace function private.standup_sessions_before_write()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if (select auth.uid()) is not null then
      new.created_by := (select auth.uid());
    end if;
    new.started_at := now();
    new.ended_at := null;
    return new;
  end if;

  new.team_id := old.team_id;
  new.created_by := old.created_by;
  new.started_at := old.started_at;
  new.date := old.date;
  if old.ended_at is not null then
    -- An ended session keeps its record; only the summary text may still be edited.
    new.ended_at := old.ended_at;
    new.attendance := old.attendance;
    new.per_person_secs := old.per_person_secs;
    new.parking_lot := old.parking_lot;
  elsif new.ended_at is not null then
    new.ended_at := now();
  end if;
  return new;
end;
$$;

create trigger standup_sessions_before_write
  before insert or update on public.standup_sessions
  for each row execute function private.standup_sessions_before_write();

create index standup_sessions_team_date_idx on public.standup_sessions (team_id, date desc);
create index blockers_raised_at_idx on public.blockers (raised_at) where resolved_at is null;

-- ---------------------------------------------------------------------------
-- Trigger functions are not callable through the API.
-- ---------------------------------------------------------------------------
revoke execute on function private.work_items_before_insert() from public, anon, authenticated;
revoke execute on function private.work_items_before_update() from public, anon, authenticated;
revoke execute on function private.work_items_history() from public, anon, authenticated;
revoke execute on function private.blockers_after_write() from public, anon, authenticated;
revoke execute on function private.daily_updates_before_write() from public, anon, authenticated;
revoke execute on function private.daily_updates_history() from public, anon, authenticated;
revoke execute on function private.item_events_before_insert() from public, anon;
revoke execute on function private.blockers_before_write() from public, anon;
revoke execute on function private.standup_sessions_before_write() from public, anon;
grant execute on function private.item_events_before_insert() to authenticated, service_role;
grant execute on function private.blockers_before_write() to authenticated, service_role;
grant execute on function private.standup_sessions_before_write() to authenticated, service_role;
