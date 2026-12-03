-- Company public holidays (FR-TEAM-04, FR-AVL-01, FR-SDLC-04, FR-BLK-02).
-- Working days are Monday to Friday minus holidays. Capacity already skipped holidays matching a
-- person's location, but no profile had a location and nothing filled the holidays table, so in
-- practice no holiday was ever counted. Everyone works in India, so holidays are company-wide:
--   * every profile's location defaults to 'IN' (existing empty values are set to 'IN');
--   * system admins maintain the 'IN' holiday list on /admin (RLS from 0004: everyone reads,
--     system admins write); each change is audited;
--   * a holiday must fall on a weekday (weekends are never working days anyway) and has a name.
-- The app passes the same list to stale flags, days in phase and blocker age (src/lib/data/holidays.ts).

alter table public.profiles alter column location set default 'IN';
update public.profiles set location = 'IN' where location is null;

alter table public.holidays
  add constraint holidays_weekday check (extract(isodow from date) between 1 and 5),
  add constraint holidays_name_length check (char_length(btrim(name)) between 1 and 80);

-- Audit: entity_id is "<location>:<date>" (the table has no id column).
create or replace function private.audit_holiday()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_row public.holidays := case when tg_op = 'DELETE' then old else new end;
begin
  insert into public.audit_log (actor_id, action, entity, entity_id, detail)
  values (
    (select auth.uid()),
    lower(tg_op),
    'holidays',
    v_row.location || ':' || v_row.date::text,
    jsonb_build_object(
      'before', case when tg_op = 'INSERT' then null else jsonb_build_object('date', old.date, 'name', old.name) end,
      'after', case when tg_op = 'DELETE' then null else jsonb_build_object('date', new.date, 'name', new.name) end
    )
  );
  return null;
end;
$$;

revoke execute on function private.audit_holiday() from public, anon, authenticated;

create trigger holidays_audit
  after insert or update or delete on public.holidays
  for each row execute function private.audit_holiday();
