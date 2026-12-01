-- Standard working week: 45 h (9 h/day x 5 days) instead of 40 h. Requirement: FR-AVL-01/02.
-- Capacity = hours/day x working days - leave - holidays - non-project time, so this raises every
-- person's weekly capacity and therefore the 80% planned limit (36 h of 45 h).
-- People still on the old default (8 h) move to 9 h; anyone a system admin set to another value
-- (e.g. a part-timer) keeps their own hours. The change is recorded by the profiles audit trigger
-- only for global_role changes, so it is noted here instead.

alter table public.profiles alter column hours_per_day set default 9;

update public.profiles set hours_per_day = 9 where hours_per_day = 8;
