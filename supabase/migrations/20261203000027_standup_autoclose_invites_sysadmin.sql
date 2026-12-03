-- Standups close by themselves and run one at a time; only system admins invite people.
-- Requirements: FR-STD-01/05, FR-TEAM-01, NFR-06.
--
-- Standups
--   * A session that is not ended closes automatically 2 hours after it started, or at the end of
--     its business day (midnight Asia/Kolkata, 0026), whichever comes first. ended_at is set to
--     that moment and the summary says it was closed automatically (attendance, timings and the
--     parking lot are kept). There is no scheduler: private.close_stale_standups() runs before
--     every new session (statement trigger) and the app calls public.close_stale_standups() when
--     it lists or opens standups, so stale sessions are closed before anyone sees them.
--   * Only one session can be in progress per scope: one per project, plus one "everyone"
--     session (project_id null). Starting another while one runs is refused (unique index); the
--     app opens the running one instead.
--   * New sessions take today's business date from the database, not from the client.
-- Invitations
--   * Only system admins may create or re-send invitations (Leads could invite but never see or
--     revoke what they sent). Leads still add people who already have an account (Members tab).
--     Existing invitations are untouched; their inviter may still revoke them.

-- ---------------------------------------------------------------------------
-- Standups: auto-close
-- ---------------------------------------------------------------------------
create or replace function private.close_stale_standups()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_closed integer;
begin
  -- Lets the session trigger keep the computed ended_at instead of stamping now().
  perform set_config('standuphub.auto_close', 'on', true);
  update public.standup_sessions s
     set ended_at = least(s.started_at + interval '2 hours', (s.date + 1)::timestamp at time zone 'Asia/Kolkata'),
         summary = coalesce(s.summary, 'Closed automatically: this standup was not ended within 2 hours. No summary was saved.')
   where s.ended_at is null
     and (s.started_at <= now() - interval '2 hours' or s.date < private.company_today());
  get diagnostics v_closed = row_count;
  perform set_config('standuphub.auto_close', 'off', true);
  return v_closed;
end;
$$;

revoke execute on function private.close_stale_standups() from public, anon;
grant execute on function private.close_stale_standups() to authenticated, service_role;

-- Callable by any signed-in user: it only ends sessions that are already past their limit.
create or replace function public.close_stale_standups()
returns integer
language sql security invoker set search_path = ''
as $$
  select private.close_stale_standups();
$$;

revoke execute on function public.close_stale_standups() from public, anon;
grant execute on function public.close_stale_standups() to authenticated;

create or replace function private.close_stale_standups_before_insert()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  perform private.close_stale_standups();
  return null;
end;
$$;

revoke execute on function private.close_stale_standups_before_insert() from public, anon;

create trigger standup_sessions_close_stale
  before insert on public.standup_sessions
  for each statement execute function private.close_stale_standups_before_insert();

-- Session bookkeeping (as 0011) plus: business date on insert, and auto-close keeps its ended_at.
create or replace function private.standup_sessions_before_write()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_auto boolean := coalesce(current_setting('standuphub.auto_close', true), 'off') = 'on';
begin
  if tg_op = 'INSERT' then
    if v_uid is not null then
      new.created_by := v_uid;
      new.started_at := now();
      new.ended_at := null;
      new.date := private.company_today();
    end if;
    return new;
  end if;

  new.project_id := old.project_id;
  new.created_by := old.created_by;
  new.started_at := old.started_at;
  new.date := old.date;
  if old.ended_at is not null then
    -- An ended session keeps its record; only the summary text may still be edited.
    new.ended_at := old.ended_at;
    new.attendance := old.attendance;
    new.per_person_secs := old.per_person_secs;
    new.parking_lot := old.parking_lot;
  elsif new.ended_at is not null and v_uid is not null and not v_auto then
    new.ended_at := now();
  end if;
  return new;
end;
$$;

-- Close what is stale now, then any older duplicates per scope, before the one-open rule.
select private.close_stale_standups();

update public.standup_sessions s
   set ended_at = now(),
       summary = coalesce(s.summary, 'Closed automatically: another standup for the same group was in progress.')
 where s.ended_at is null
   and exists (
     select 1 from public.standup_sessions t
     where t.ended_at is null
       and t.project_id is not distinct from s.project_id
       and (t.started_at, t.id) > (s.started_at, s.id)
   );

create unique index standup_sessions_one_open_per_scope
  on public.standup_sessions ((coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid)))
  where ended_at is null;

-- ---------------------------------------------------------------------------
-- Invitations: system admins only.
-- create_invitation is SECURITY DEFINER, but auth.uid() is still the caller, so this guard sees
-- who is inviting. The service role / seed (no JWT) is not restricted.
-- ---------------------------------------------------------------------------
create or replace function private.guard_invitation_sysadmin()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not private.is_sysadmin() then
    raise exception 'Only system administrators can invite people.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function private.guard_invitation_sysadmin() from public, anon;

create trigger invitations_sysadmin_only
  before insert on public.invitations
  for each row execute function private.guard_invitation_sysadmin();

-- Re-send (0025): system admins only.
create or replace function private.resend_invitation(p_id uuid)
returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_inv public.invitations%rowtype;
  v_expires timestamptz := now() + interval '14 days';
begin
  if v_caller is null then
    raise exception 'You must be signed in to re-send an invitation.' using errcode = '42501';
  end if;
  if not private.is_sysadmin() then
    raise exception 'Only system administrators can invite people.' using errcode = '42501';
  end if;

  select * into v_inv from public.invitations where id = p_id for update;
  if not found then
    raise exception 'That invitation was not found, or you do not have permission to re-send it.' using errcode = '42501';
  end if;
  if v_inv.accepted_at is not null or v_inv.revoked_at is not null then
    raise exception 'Only pending or expired invitations can be re-sent.' using errcode = '22023';
  end if;

  update public.invitations set expires_at = v_expires where id = p_id;

  insert into public.audit_log (actor_id, action, entity, entity_id, detail)
  values (v_caller, 'invite_resend', 'invitations', p_id::text,
          jsonb_build_object('email', v_inv.email, 'before', v_inv.expires_at, 'after', v_expires));

  return v_expires;
end;
$$;
