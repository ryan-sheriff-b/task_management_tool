-- Let the service role (seed scripts, the Phase 2 Rocketlane sync) supply historical timestamps.
-- Requirements: FR-HIST-01/04 (history is still written only by the database or trusted scripts),
-- NFR-06. Signed-in users are unchanged: their event time, blocker resolve time and standup
-- start/end are always set to now() by these triggers, so nobody can back-date history.
--
-- auth.uid() is null only for the service role and direct database sessions; RLS already denies
-- those paths to API users (anon has no table privileges).

-- item_events: a direct insert by a user (timeline comment) is stamped now(); the service role may
-- write an event with its original time.
create or replace function private.item_events_before_insert()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if pg_trigger_depth() <= 1 and (select auth.uid()) is not null then
    new.at := now();
  end if;
  return new;
end;
$$;

-- blockers: users get now() for raise and resolve; the service role may supply both.
create or replace function private.blockers_before_write()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    if v_uid is not null then
      new.raised_by := v_uid;
      new.raised_at := now();
      new.resolved_at := null;
      new.note := null;
    end if;
    return new;
  end if;

  new.work_item_id := old.work_item_id;
  new.raised_by := old.raised_by;
  new.raised_at := old.raised_at;

  if old.resolved_at is not null and new.resolved_at is null then
    raise exception 'a resolved blocker cannot be reopened; raise a new one' using errcode = '42501';
  end if;
  if old.resolved_at is null and new.resolved_at is not null then
    if v_uid is not null then
      new.resolved_at := now();
    end if;
  elsif old.resolved_at is not null then
    new.resolved_at := old.resolved_at;
  end if;
  return new;
end;
$$;

-- standup_sessions: users start and end at now(); the service role may record a past session.
create or replace function private.standup_sessions_before_write()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    if v_uid is not null then
      new.created_by := v_uid;
      new.started_at := now();
      new.ended_at := null;
    end if;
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
  elsif new.ended_at is not null and v_uid is not null then
    new.ended_at := now();
  end if;
  return new;
end;
$$;
