-- One standard working day for everyone: 9 h/day, 45 h/week (FR-AVL-01/02).
-- 0014 made 9 h the default but let a system admin keep other hours per person. The product owner
-- has decided hours are not set per person: everyone works the standard week. Capacity is still
-- hours/day x working days - leave - holidays - non-project time, so leave and non-project time
-- remain the way to record less time on a given day.
-- The column stays (availability_inputs and the app read it), but a CHECK pins it to 9 so no
-- code path (UI, API, seed) can set other hours. The profiles audit trigger records global_role
-- changes only, so this one-off reset is noted here instead.

update public.profiles set hours_per_day = 9 where hours_per_day is distinct from 9;

alter table public.profiles alter column hours_per_day set default 9;

alter table public.profiles
  add constraint profiles_hours_per_day_standard check (hours_per_day = 9);
