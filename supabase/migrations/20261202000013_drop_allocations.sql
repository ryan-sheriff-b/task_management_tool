-- Drop manual allocation % (decision 2 Dec 2026). Planned load is calculated from task hours.
-- Requirements: FR-AVL-01/02/03, FR-TEAM-02 (replaced), NFR-08.
--
-- New model:
--   capacity (per person, per period) = hours_per_day × working days
--                                       − leave − holidays − non-project time
--   planned load                      = remaining hours of the person's open items in stages 2–7
--                                       (remaining → estimate → project default)
--   planned limit                     = app_settings.planned_allocation_cap (% of capacity, default 80);
--                                       the rest stays free for ad hoc work. Enforced by the app's
--                                       item actions using src/lib/domain (not by a table any more).
--
-- DATA LOSS (intended): every allocation row is deleted.

-- ---------------------------------------------------------------------------
-- 1. availability_inputs without allocations. Recreated BEFORE the table is dropped: SQL function
--    bodies are not dependency-tracked, so the old version would only fail at call time.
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
-- The public wrapper (SECURITY INVOKER) and the grants from migration 0006 are unchanged.

-- ---------------------------------------------------------------------------
-- 2. Drop the allocation RPCs, the planned-limit trigger and the guard/audit triggers.
-- ---------------------------------------------------------------------------
drop function if exists public.set_week_allocations(date, text, jsonb);
drop function if exists public.allocation_intervals(uuid[]);
drop function if exists private.allocation_intervals(uuid[]);

drop trigger if exists allocations_planned_cap on public.allocations;
drop trigger if exists allocations_guard_write on public.allocations;
drop trigger if exists allocations_audit on public.allocations;
drop function if exists private.check_planned_allocation_cap();
drop function if exists private.guard_allocation_write();

-- ---------------------------------------------------------------------------
-- 3. Drop the table (its RLS policies, indexes and the membership foreign key go with it).
-- ---------------------------------------------------------------------------
drop table public.allocations;

-- ---------------------------------------------------------------------------
-- 4. The planned limit stays as a setting, with a new meaning.
-- ---------------------------------------------------------------------------
comment on column public.app_settings.planned_allocation_cap is
  'Share of a person''s weekly capacity (percent) that planned task hours may fill; the rest stays free for ad hoc work. Enforced by the app (item actions).';
