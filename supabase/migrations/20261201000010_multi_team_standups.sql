-- Cross-team ("all teams") standup sessions. Requirements: FR-STD-01..05, FR-STD-07, NFR-02.
-- A session covers either ONE team (team_id, as before) or SEVERAL teams (team_ids, team_id null).
-- Multi-team sessions are started by a system admin, or by a lead who leads EVERY covered team.
-- Anyone who is a member or lead of ANY covered team may read the session.

alter table public.standup_sessions alter column team_id drop not null;
alter table public.standup_sessions add column team_ids uuid[] not null default '{}';
alter table public.standup_sessions
  add constraint standup_sessions_one_shape check (
    (team_id is not null and cardinality(team_ids) = 0)
    or (team_id is null and cardinality(team_ids) > 0)
  );
create index standup_sessions_team_ids_idx on public.standup_sessions using gin (team_ids);
create index standup_sessions_global_idx on public.standup_sessions (started_at desc) where team_id is null;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- The caller is a member or lead of at least one of the teams.
create or replace function private.in_any_team(p_team_ids uuid[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.team_members tm
    where tm.team_id = any (p_team_ids) and tm.user_id = (select auth.uid())
  ) or exists (
    select 1 from public.team_leads tl
    where tl.team_id = any (p_team_ids) and tl.user_id = (select auth.uid())
  );
$$;

-- The caller leads every one of the teams (and the list is not empty).
create or replace function private.leads_all_teams(p_team_ids uuid[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select cardinality(p_team_ids) > 0
    and not exists (
      select 1 from unnest(p_team_ids) as t(team_id)
      where not exists (
        select 1 from public.team_leads tl
        where tl.team_id = t.team_id and tl.user_id = (select auth.uid())
      )
    );
$$;

revoke execute on function private.in_any_team(uuid[]) from public, anon;
revoke execute on function private.leads_all_teams(uuid[]) from public, anon;
grant execute on function private.in_any_team(uuid[]) to authenticated, service_role;
grant execute on function private.leads_all_teams(uuid[]) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Policies (replace select and insert; update stays "starter only")
-- ---------------------------------------------------------------------------
drop policy standup_sessions_select_team on public.standup_sessions;
create policy standup_sessions_select_team on public.standup_sessions
  for select to authenticated
  using (
    private.is_sysadmin()
    or (team_id is not null and (private.is_team_member(team_id) or private.is_lead_of_team(team_id)))
    or (team_id is null and private.in_any_team(team_ids))
  );

drop policy standup_sessions_insert_lead on public.standup_sessions;
create policy standup_sessions_insert_lead on public.standup_sessions
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (
      private.is_sysadmin()
      or (team_id is not null and private.is_lead_of_team(team_id))
      or (team_id is null and private.leads_all_teams(team_ids))
    )
  );

-- ---------------------------------------------------------------------------
-- Trigger: as migration 0009, plus team_ids is fixed once the session exists.
-- ---------------------------------------------------------------------------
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
    -- Keep the covered teams unique and in a stable order.
    new.team_ids := coalesce((select array_agg(distinct t order by t) from unnest(new.team_ids) as t), '{}');
    return new;
  end if;

  new.team_id := old.team_id;
  new.team_ids := old.team_ids;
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
