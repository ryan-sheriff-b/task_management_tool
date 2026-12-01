-- The planned limit (app_settings.planned_allocation_cap, default 80%) becomes a hard database
-- rule (FR-AVL-02, FR-ITEM-01/02, NFR-02). Until now only the Server Actions checked it, so a
-- direct API call could plan someone past it. The app check stays for friendly messages; this
-- trigger is the final gate. It mirrors src/lib/domain/planned-limit.ts (checkPlannedLimit):
--
--   * Week checked: the work week (Mon–Fri) of the task's due date; no due date or overdue =
--     the assignee's current week ("today" = private.user_today(assignee)).
--   * Planned = effective hours (remaining → estimate → project default) of the assignee's open
--     tasks in phases 2–7 of ACTIVE projects that count in that week (due in it, or – for the
--     current week – undated/overdue), including the changed task.
--   * Capacity = Σ weekdays [hours_per_day × (1 − leave) × (0 on a holiday) − non-project], ≥ 0.
--   * Only a change that ADDS hours for that person in that week is checked (assign, re-estimate
--     up, Backlog → phase 2–7, reopen, due date moved into a full week). Lowering hours,
--     completing, moving to Backlog or unassigning is never blocked.
--   * Refused when planned > cap% of capacity, or when capacity is 0 and hours would be added.
-- Calls without a JWT (service role, seed) are not checked, as in the other guards.
-- A transaction-level advisory lock per assignee serialises concurrent changes for one person.

create or replace function private.item_load_hours(p_remaining numeric, p_estimate numeric, p_project uuid)
returns numeric
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    p_remaining,
    p_estimate,
    (select pr.default_estimate_h from public.projects pr where pr.id = p_project),
    4
  );
$$;

-- Capacity in hours of one person over [p_from, p_to] (weekdays only), as periodCapacity().
create or replace function private.capacity_hours(p_user_id uuid, p_from date, p_to date)
returns numeric
language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(greatest(0,
    pf.hours_per_day
      * (1 - coalesce((
          select case when max(l.portion) >= 1 then 1 when max(l.portion) >= 0.5 then 0.5 else 0 end
          from public.leave l where l.user_id = pf.id and l.date = d.day
        ), 0))
      * case when exists (
          select 1 from public.holidays h where h.location = pf.location and h.date = d.day
        ) then 0 else 1 end
      - coalesce((
          select sum(n.hours) from public.non_project_time n
          where n.user_id = pf.id
            and (n.date = d.day or (n.date is null and n.weekday = extract(isodow from d.day)::int))
        ), 0)
  )), 0)
  from public.profiles pf
  cross join lateral (
    select g::date as day from generate_series(p_from, p_to, interval '1 day') g
    where extract(isodow from g) between 1 and 5
  ) d
  where pf.id = p_user_id;
$$;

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

revoke execute on function private.item_load_hours(numeric, numeric, uuid) from public, anon;
revoke execute on function private.capacity_hours(uuid, date, date) from public, anon;
revoke execute on function private.enforce_planned_limit() from public, anon, authenticated;
grant execute on function private.item_load_hours(numeric, numeric, uuid) to authenticated, service_role;
grant execute on function private.capacity_hours(uuid, date, date) to authenticated, service_role;

-- AFTER, so the row is final (0019 keeps remaining_h = estimate_h; 0016 owns status fields).
create trigger work_items_planned_limit
  after insert or update of assignee_id, stage, status, estimate_h, remaining_h, due_date, project_id
  on public.work_items
  for each row execute function private.enforce_planned_limit();
