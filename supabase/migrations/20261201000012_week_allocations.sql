-- Weekly allocation grid (FR-TEAM-02): set many people's % per project for one week in one call.
-- SECURITY INVOKER: every insert/update/delete below runs under the caller's RLS (project admins
-- for their projects, system admins for all) and through the existing allocation guard and audit
-- triggers. The whole call is one transaction: a refused cell rolls back every cell.
--
-- p_week_start  a Monday
-- p_mode        'week'   = only that week (Mon–Sun); existing ranges are split around it
--               'onward' = from that Monday on; later ranges are replaced
-- p_cells       [{"user_id": uuid, "project_id": uuid, "percent": 0..100}]  (0 = no allocation)

create or replace function public.set_week_allocations(p_week_start date, p_mode text, p_cells jsonb)
returns int
language plpgsql security invoker set search_path = ''
as $$
declare
  v_start date := p_week_start;
  v_end date;               -- inclusive; null = open-ended (onward)
  v_cell jsonb;
  v_user uuid;
  v_project uuid;
  v_percent numeric;
  r record;
  v_count int := 0;
begin
  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    raise exception 'The week must start on a Monday.' using errcode = '22023';
  end if;
  if p_mode not in ('week', 'onward') then
    raise exception 'Choose this week only or from this week onwards.' using errcode = '22023';
  end if;
  if p_cells is null or jsonb_typeof(p_cells) <> 'array' then
    raise exception 'Nothing to save.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_cells) > 2000 then
    raise exception 'Too many changes at once.' using errcode = '22023';
  end if;

  v_end := case when p_mode = 'week' then v_start + 6 else null end;

  for v_cell in select * from jsonb_array_elements(p_cells) loop
    v_user := (v_cell ->> 'user_id')::uuid;
    v_project := (v_cell ->> 'project_id')::uuid;
    v_percent := (v_cell ->> 'percent')::numeric;
    if v_user is null or v_project is null or v_percent is null or v_percent < 0 or v_percent > 100 then
      raise exception 'Each allocation must be between 0 and 100 percent.' using errcode = '22023';
    end if;

    -- Make room: shorten, split or remove every range of this person on this project that
    -- overlaps the target period.
    for r in
      select a.id, a.percent, a.from_date, a.to_date
      from public.allocations a
      where a.user_id = v_user
        and a.project_id = v_project
        and a.from_date <= coalesce(v_end, 'infinity'::date)
        and (a.to_date is null or a.to_date >= v_start)
      order by a.from_date
      for update
    loop
      if r.from_date < v_start then
        -- Keep the part before the period.
        update public.allocations set to_date = v_start - 1 where id = r.id;
        -- In week mode, keep the part after the week as its own range.
        if v_end is not null and (r.to_date is null or r.to_date > v_end) then
          insert into public.allocations (user_id, project_id, percent, from_date, to_date)
          values (v_user, v_project, r.percent, v_end + 1, r.to_date);
        end if;
      elsif v_end is not null and (r.to_date is null or r.to_date > v_end) then
        -- Starts inside the week and runs past it: keep only the part after the week.
        update public.allocations set from_date = v_end + 1 where id = r.id;
      else
        delete from public.allocations where id = r.id;
      end if;
    end loop;

    if v_percent > 0 then
      insert into public.allocations (user_id, project_id, percent, from_date, to_date)
      values (v_user, v_project, v_percent, v_start, v_end);
    end if;
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke execute on function public.set_week_allocations(date, text, jsonb) from public, anon;
grant execute on function public.set_week_allocations(date, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Planned allocation limit (default 80%): the rest stays free for ad hoc work.
-- Strictly enforced for every allocation write by signed-in users (grid, project form, API).
-- Checked at COMMIT (deferred), so set_week_allocations may split ranges mid-transaction;
-- the final state is what counts. The service role (seed scripts, Phase 2 sync) is exempt.
-- ---------------------------------------------------------------------------
alter table public.app_settings
  add column planned_allocation_cap numeric(5,2) not null default 80
    check (planned_allocation_cap > 0 and planned_allocation_cap <= 100);

create or replace function private.check_planned_allocation_cap()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_cap numeric;
  v_max numeric;
begin
  if (select auth.uid()) is null then
    return null;
  end if;

  select coalesce(s.planned_allocation_cap, 80) into v_cap from public.app_settings s where s.id = true;

  -- The total only rises where a range starts, so check NEW's start and every other range start
  -- inside NEW's period, summing the person's allocations across ALL projects on that day.
  select max(t.total) into v_max
  from (
    select d.day, sum(a.percent) as total
    from (
      select new.from_date as day
      union
      select a2.from_date
      from public.allocations a2
      where a2.user_id = new.user_id
        and a2.from_date >= new.from_date
        and (new.to_date is null or a2.from_date <= new.to_date)
    ) d
    join public.allocations a
      on a.user_id = new.user_id
     and a.from_date <= d.day
     and (a.to_date is null or a.to_date >= d.day)
    group by d.day
  ) t;

  if v_max > v_cap then
    raise exception 'Planned allocation above the limit: a person''s total across projects cannot exceed the planned limit, so time stays free for ad hoc work.'
      using errcode = '23514';
  end if;
  return null;
end;
$$;

revoke execute on function private.check_planned_allocation_cap() from public, anon, authenticated;

create constraint trigger allocations_planned_cap
  after insert or update on public.allocations
  deferrable initially deferred
  for each row execute function private.check_planned_allocation_cap();
