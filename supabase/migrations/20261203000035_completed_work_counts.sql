-- Completed work counts as time spent (FR-AVL-01, FR-AVL-02). Until now availability and the
-- planned limit only counted OPEN tasks, so work recorded as done (often afterwards, with a past
-- due date) vanished from a person's day and week. Now:
--   * a done task counts its estimate (or the project default) on its WORK DATE: the due date when
--     that is on or before the day it was completed, otherwise the completion day (company date);
--   * it counts in any phase (finished Backlog work was still time spent), in active projects;
--   * the planned limit includes that completed work for the week checked. Completing a task is
--     still never refused (the check only runs for open tasks in phases 2-7).
-- Mirrors workDateOf / countsInPeriod / todayAvailability in src/lib/domain/availability.ts.

create or replace function private.work_date(p_due date, p_closed_at timestamptz)
returns date
language sql stable set search_path = ''
as $$
  select case
    when p_closed_at is null then null
    when p_due is not null and p_due < (p_closed_at at time zone 'Asia/Kolkata')::date then p_due
    else (p_closed_at at time zone 'Asia/Kolkata')::date
  end;
$$;

revoke execute on function private.work_date(date, timestamptz) from public, anon;
grant execute on function private.work_date(date, timestamptz) to authenticated, service_role;

-- Same as migration 0023, plus completed work in the period.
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
      -- Open items that count toward load (stages 2-7, active projects), then completed work whose
      -- work date falls in the period (any phase); numbers only for hidden projects.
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
      ), '[]'::jsonb) || coalesce((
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
          'work_date', private.work_date(w.due_date, w.closed_at),
          'picked_today', false
        ))
        from public.work_items w
        join public.projects pr on pr.id = w.project_id
        where w.assignee_id = p.id
          and w.status = 'done'
          and w.closed_at is not null
          and pr.archived_at is null
          and private.work_date(w.due_date, w.closed_at) between p_from and p_to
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

-- Same as migration 0024, plus completed work in the week checked.
create or replace function private.enforce_planned_limit()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_today date;
  v_anchor date;
  v_from date;
  v_to date;
  v_after numeric;
  v_before numeric := 0;
  v_others numeric;
  v_capacity numeric;
  v_cap numeric;
begin
  if (select auth.uid()) is null or new.assignee_id is null then
    return null;
  end if;
  -- The task as it is now must count toward load, in an active project.
  if new.stage not between 2 and 7 or new.status = 'done'::public.item_status
     or private.is_project_archived(new.project_id) then
    return null;
  end if;

  v_today := private.user_today(new.assignee_id);
  v_anchor := case when new.due_date is null or new.due_date < v_today then v_today else new.due_date end;
  v_from := v_anchor - (extract(isodow from v_anchor)::int - 1);
  v_to := v_from + 4;

  v_after := private.item_load_hours(new.remaining_h, new.estimate_h, new.project_id);

  -- What the task already counted for this person in that week before the change.
  if tg_op = 'UPDATE'
     and old.assignee_id is not distinct from new.assignee_id
     and old.stage between 2 and 7
     and old.status <> 'done'::public.item_status
     and (
       (old.due_date between v_from and v_to)
       or (v_from <= v_today and v_today <= v_to and (old.due_date is null or old.due_date < v_today))
     ) then
    v_before := private.item_load_hours(old.remaining_h, old.estimate_h, old.project_id);
  end if;

  if v_after <= v_before + 0.000001 then
    return null;  -- adds nothing in that week
  end if;

  perform pg_advisory_xact_lock(hashtextextended('planned_limit:' || new.assignee_id::text, 0));

  select coalesce(sum(private.item_load_hours(w.remaining_h, w.estimate_h, w.project_id)), 0)
    into v_others
    from public.work_items w
    join public.projects pr on pr.id = w.project_id
   where w.assignee_id = new.assignee_id
     and w.id <> new.id
     and w.stage between 2 and 7
     and w.status <> 'done'::public.item_status
     and pr.archived_at is null
     and (
       (w.due_date between v_from and v_to)
       or (v_from <= v_today and v_today <= v_to and (w.due_date is null or w.due_date < v_today))
     );

  -- Work already completed in that week counts too (estimate or project default, any phase).
  v_others := v_others + coalesce((
    select sum(private.item_load_hours(null, w.estimate_h, w.project_id))
      from public.work_items w
      join public.projects pr on pr.id = w.project_id
     where w.assignee_id = new.assignee_id
       and w.id <> new.id
       and w.status = 'done'::public.item_status
       and w.closed_at is not null
       and pr.archived_at is null
       and private.work_date(w.due_date, w.closed_at) between v_from and v_to
  ), 0);

  v_capacity := private.capacity_hours(new.assignee_id, v_from, v_to);
  v_cap := coalesce((select s.planned_allocation_cap from public.app_settings s where s.id), 80);

  if v_capacity <= 0 or (v_others + v_after) > v_capacity * v_cap / 100 + 0.000001 then
    raise exception 'this would take the person past their planned limit for that week'
      using errcode = '23514',
            detail = format('planned %s h of %s h capacity, limit %s%%, week %s', v_others + v_after, v_capacity, v_cap, v_from);
  end if;

  return null;
end;
$$;
