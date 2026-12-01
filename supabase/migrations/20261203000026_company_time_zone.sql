-- One business date for everyone (FR-UPD-01, FR-UPD-04, FR-AVL-01/03, FR-STD-01).
-- Everyone works in India, so "today" – daily updates, Today picks, availability, the planned
-- limit, leave rules, standup dates – is the date in Asia/Kolkata for every person. Before this,
-- private.user_today used each profile's time zone while screens used the viewer's or a project's,
-- so someone could show "Not submitted" after posting. Profiles keep their time zone as a
-- secondary setting, used by the app only to show clock times.
-- The app mirrors this with COMPANY_TIME_ZONE / companyToday() in src/lib/domain/dates.ts.

create or replace function private.company_today()
returns date
language sql stable set search_path = ''
as $$
  select (now() at time zone 'Asia/Kolkata')::date;
$$;

revoke execute on function private.company_today() from public, anon;
grant execute on function private.company_today() to authenticated, service_role;

-- Same signature as 0005 so every policy, trigger and RPC that calls it follows automatically.
-- The parameter is kept for compatibility; the date no longer depends on the person.
create or replace function private.user_today(p_user_id uuid)
returns date
language sql stable security definer set search_path = ''
as $$
  select private.company_today();
$$;
