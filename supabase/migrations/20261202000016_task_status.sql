-- Phases and task status (decided 2 Dec 2026). FR-ITEM-02, FR-SDLC-01..05, FR-HIST-04, FR-AVL-01.
--
-- "Stages" are now called PHASES in the app (the column stays work_items.stage):
--   1 Backlog (not yet planned) · 2 Requirements · 3 Design · 4 Development · 5 Code review
--   6 QA / Testing · 7 UAT
-- Every task belongs to one phase and has a STATUS: todo → in_progress → done.
-- 'done' completes the task inside its phase (closed_at is set; it does not move phase).
-- The old stage 8 "Done" is retired: closed tasks get status 'done' and go back to the phase
-- they were closed from (taken from their 'closed' history event; UAT when unknown).
-- Planned hours (and the 80% limit) count tasks in phases 2–7 that are not done.

alter type public.item_event_type add value if not exists 'status_changed';

create type public.item_status as enum ('todo', 'in_progress', 'done');

alter table public.work_items
  add column status public.item_status not null default 'todo',
  add column status_since timestamptz not null default now();

-- Backfill without firing the per-row update triggers (they would reset times and write history).
alter table public.work_items disable trigger work_items_before_update;
alter table public.work_items disable trigger work_items_history;

update public.work_items
   set status = case when stage = 8 then 'done'::public.item_status
                     when stage = 1 then 'todo'::public.item_status
                     else 'in_progress'::public.item_status end,
       status_since = coalesce(case when stage = 8 then closed_at end, stage_since);

update public.work_items w
   set stage = least(greatest(coalesce((
         select (e.before ->> 'stage')::smallint
         from public.item_events e
         where e.work_item_id = w.id and e.event_type = 'closed'
         order by e.at desc, e.id desc
         limit 1
       ), 7), 1), 7)
 where w.stage = 8;

-- closed_at is set exactly for completed tasks (enforced below).
update public.work_items
   set closed_at = case when status = 'done' then coalesce(closed_at, stage_since) else null end;

alter table public.work_items enable trigger work_items_before_update;
alter table public.work_items enable trigger work_items_history;

alter table public.work_items add constraint work_items_phase_check check (stage between 1 and 7);
alter table public.work_items add constraint work_items_closed_when_done
  check ((status = 'done') = (closed_at is not null));

update public.stages set name = 'Done (retired)', counts_in_load = false where id = 8;

create index work_items_open_assignee_status_idx on public.work_items (assignee_id) where status <> 'done';

-- ---------------------------------------------------------------------------
-- Status bookkeeping. Runs after the existing BEFORE triggers (alphabetical order:
-- work_items_before_* < work_items_status_sync), so it owns closed_at from now on.
-- ---------------------------------------------------------------------------
create or replace function private.work_items_status_sync()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    if new.status = 'done' then
      new.closed_at := case when v_uid is null then coalesce(new.closed_at, now()) else now() end;
      new.remaining_h := 0;
    else
      new.closed_at := null;
    end if;
    if v_uid is not null then
      new.status_since := now();
    end if;
    return new;
  end if;

  if new.status = 'done' then
    if old.status = 'done' then
      new.closed_at := old.closed_at;
    else
      -- Completing the task: nothing left to do. The service role may keep a historical time.
      new.closed_at := case when v_uid is null then coalesce(new.closed_at, now()) else now() end;
      new.remaining_h := 0;
    end if;
  else
    new.closed_at := null;
  end if;

  if new.status is distinct from old.status then
    if v_uid is not null or new.status_since is not distinct from old.status_since then
      new.status_since := now();
    end if;
  elsif v_uid is not null then
    new.status_since := old.status_since;
  end if;
  return new;
end;
$$;

create trigger work_items_status_sync
  before insert or update on public.work_items
  for each row execute function private.work_items_status_sync();

-- History for status changes: completed → 'closed', back from done → 'reopened',
-- To do ↔ In progress → 'status_changed'. Phase moves stay 'stage_changed' (work_items_history).
create or replace function private.work_items_status_history()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    insert into public.item_events (work_item_id, event_type, actor_id, before, after)
    values (
      new.id,
      case
        when new.status = 'done' then 'closed'::public.item_event_type
        when old.status = 'done' then 'reopened'::public.item_event_type
        else 'status_changed'::public.item_event_type
      end,
      (select auth.uid()),
      jsonb_build_object('status', old.status, 'stage', old.stage),
      jsonb_build_object('status', new.status, 'stage', new.stage)
    );
  end if;
  return null;
end;
$$;

create trigger work_items_status_history
  after update on public.work_items
  for each row execute function private.work_items_status_history();

revoke execute on function private.work_items_status_sync() from public, anon;
grant execute on function private.work_items_status_sync() to authenticated, service_role;
revoke execute on function private.work_items_status_history() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Today picks: only the person's own unfinished tasks (was: stage < 8).
-- ---------------------------------------------------------------------------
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
      and w.status <> 'done'
  ), '{}');
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.created_at := now();
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Availability inputs: as migration 0013, but completed tasks no longer count and each item
-- carries its status.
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
      -- Open items that count toward load (stages 2-7), as numbers only for hidden projects.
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
