-- Three small rules (3 Dec 2026):
--   1. Re-send an invitation (FR-TEAM-01): renews its link for another 14 days.
--   2. Leave dates (FR-TEAM-03, FR-AVL-01): working days only, not in the past, at most a year ahead.
--   3. Task history (FR-HIST-01/04): type and external reference changes are recorded; the
--      redundant remaining_changed rows (0019 keeps remaining = estimate) are no longer written.

-- ---------------------------------------------------------------------------
-- 1. Re-send an invitation.
-- Invitations are not emailed by the app: the inviter copies the link (or opens a mail draft).
-- Links expire 14 days after they are created (0008). Re-sending a pending or expired invitation
-- sets expires_at to now() + 14 days; the link (its id) stays the same. Accepted or revoked
-- invitations cannot be re-sent. Same rights as revoking: the inviter or a system admin.
-- The one-open-per-email index already counts expired rows, so no second open row can exist.
-- ---------------------------------------------------------------------------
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

  select * into v_inv from public.invitations where id = p_id for update;

  if not found or not (private.is_sysadmin() or v_inv.invited_by = v_caller) then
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

revoke execute on function private.resend_invitation(uuid) from public, anon;
grant execute on function private.resend_invitation(uuid) to authenticated;

create or replace function public.resend_invitation(p_id uuid)
returns timestamptz
language sql security invoker set search_path = ''
as $$
  select private.resend_invitation(p_id);
$$;

revoke execute on function public.resend_invitation(uuid) from public, anon;
grant execute on function public.resend_invitation(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Leave dates. Applies to every signed-in writer (the person, a Lead or a system admin);
-- the service role / seed is not restricted. Existing rows are untouched and can still be removed.
-- "Today" is the person's own date (their time zone), as for daily updates.
-- ---------------------------------------------------------------------------
create or replace function private.guard_leave_dates()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  v_today date;
begin
  if (select auth.uid()) is null then
    return new;
  end if;
  v_today := private.user_today(new.user_id);
  if new.date < v_today then
    raise exception 'leave cannot be in the past' using errcode = '23514';
  end if;
  if extract(isodow from new.date) > 5 then
    raise exception 'leave can only be taken on working days (Monday to Friday)' using errcode = '23514';
  end if;
  if new.date > (v_today + interval '1 year')::date then
    raise exception 'leave can be planned up to one year ahead' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke execute on function private.guard_leave_dates() from public, anon;

create trigger leave_guard_dates
  before insert or update of date, user_id on public.leave
  for each row execute function private.guard_leave_dates();

-- ---------------------------------------------------------------------------
-- 3. Task history: type and external reference changes.
-- ---------------------------------------------------------------------------
alter type public.item_event_type add value if not exists 'type_changed';
alter type public.item_event_type add value if not exists 'external_ref_changed';

-- Same as 0005 without the retired stage-8 branches (status events come from 0016's
-- work_items_status_history) and without remaining_changed, plus type and external reference.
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
      'assignee_id', new.assignee_id, 'estimate_h', new.estimate_h, 'due_date', new.due_date,
      'external_ref', new.external_ref
    ));
    return null;
  end if;

  if new.stage is distinct from old.stage then
    insert into public.item_events (work_item_id, event_type, actor_id, before, after)
    values (v_id, 'stage_changed', v_actor,
      jsonb_build_object('stage', old.stage),
      jsonb_build_object('stage', new.stage));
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

  if new.type is distinct from old.type then
    insert into public.item_events (work_item_id, event_type, actor_id, before, after)
    values (v_id, 'type_changed', v_actor,
      jsonb_build_object('type', old.type),
      jsonb_build_object('type', new.type));
  end if;

  if new.external_ref is distinct from old.external_ref then
    insert into public.item_events (work_item_id, event_type, actor_id, before, after)
    values (v_id, 'external_ref_changed', v_actor,
      jsonb_build_object('external_ref', old.external_ref),
      jsonb_build_object('external_ref', new.external_ref));
  end if;

  return null;
end;
$$;
