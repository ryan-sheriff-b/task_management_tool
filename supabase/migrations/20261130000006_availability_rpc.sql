-- Availability inputs RPC (Phase 1, Block 4). Source: PHASE1_PLAN.md section 4.4, decisions D3/D4.
-- Requirements: FR-AVL-01/02/03, NFR-08, NFR-09.
--
-- A teammate's or lead's view needs a person's TOTAL load, including projects the viewer is not
-- in. Item rows stay hidden: for projects the caller is not a member of, this returns numbers only
-- (no item id, key or title) and the project is masked to its client code with a null project_id.
-- The maths itself lives in src/lib/domain/availability.ts.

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
      'allocations', coalesce((
        select jsonb_agg(jsonb_build_object(
          'project_id', case when private.can_view_project(a.project_id) then a.project_id end,
          'label', case when private.can_view_project(a.project_id) then pr.name else pr.client_code end,
          'percent', a.percent,
          'from_date', a.from_date,
          'to_date', a.to_date
        ) order by a.from_date)
        from public.allocations a
        join public.projects pr on pr.id = a.project_id
        where a.user_id = p.id
          and a.from_date <= p_to
          and (a.to_date is null or a.to_date >= p_from)
      ), '[]'::jsonb),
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

create or replace function public.availability_inputs(p_user_ids uuid[], p_from date, p_to date)
returns table (user_id uuid, data jsonb)
language sql stable security invoker set search_path = ''
as $$
  select i.user_id, i.data from private.availability_inputs(p_user_ids, p_from, p_to) i;
$$;

revoke execute on function private.availability_inputs(uuid[], date, date) from public, anon;
revoke execute on function public.availability_inputs(uuid[], date, date) from public, anon;
grant execute on function private.availability_inputs(uuid[], date, date) to authenticated, service_role;
grant execute on function public.availability_inputs(uuid[], date, date) to authenticated, service_role;
