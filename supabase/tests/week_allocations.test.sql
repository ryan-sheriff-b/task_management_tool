-- pgTAP: migration 0012 set_week_allocations (weekly allocation grid, FR-TEAM-02).
begin;
select plan(14);

create schema test_helpers;
create function test_helpers.login(p_uid uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

-- pm administers PWA; dev is a member of PWA and PWB (pm is not in PWB).
insert into auth.users (id, email, aud, role, instance_id) values
  ('40000000-0000-0000-0000-000000000001', 'wa-pm@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('40000000-0000-0000-0000-000000000002', 'wa-dev@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
insert into public.projects (id, key, name, client_code) values
  ('e4000000-0000-0000-0000-000000000001', 'PWA', 'Week A', 'C-401'),
  ('e4000000-0000-0000-0000-000000000002', 'PWB', 'Week B', 'C-402');
insert into public.project_members (project_id, user_id, project_role) values
  ('e4000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', 'admin'),
  ('e4000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002', 'member'),
  ('e4000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000002', 'member');
-- dev: 60% on PWA, open-ended since 2 Nov 2026.
insert into public.allocations (user_id, project_id, percent, from_date)
values ('40000000-0000-0000-0000-000000000002', 'e4000000-0000-0000-0000-000000000001', 60, '2026-11-02');

do $$ begin perform test_helpers.login('40000000-0000-0000-0000-000000000001'); end $$;  -- pm

-- Week only: 30% for the week of 7 Dec splits the open-ended 60% around it.
select lives_ok(
  $$select public.set_week_allocations('2026-12-07', 'week',
      '[{"user_id":"40000000-0000-0000-0000-000000000002","project_id":"e4000000-0000-0000-0000-000000000001","percent":30}]')$$,
  'a project admin can set a week''s allocation for a member'
);

select is(
  (select array_agg(percent::int || ':' || from_date || '..' || coalesce(to_date::text, 'open') order by from_date)
     from public.allocations
    where user_id = '40000000-0000-0000-0000-000000000002' and project_id = 'e4000000-0000-0000-0000-000000000001'),
  array['60:2026-11-02..2026-12-06', '30:2026-12-07..2026-12-13', '60:2026-12-14..open'],
  'week mode splits an open-ended allocation around the week'
);

-- Onward: 80% from 14 Dec replaces everything from then on.
select lives_ok(
  $$select public.set_week_allocations('2026-12-14', 'onward',
      '[{"user_id":"40000000-0000-0000-0000-000000000002","project_id":"e4000000-0000-0000-0000-000000000001","percent":80}]')$$,
  'a project admin can set an allocation from a week onwards'
);

select is(
  (select array_agg(percent::int || ':' || from_date || '..' || coalesce(to_date::text, 'open') order by from_date)
     from public.allocations
    where user_id = '40000000-0000-0000-0000-000000000002' and project_id = 'e4000000-0000-0000-0000-000000000001'),
  array['60:2026-11-02..2026-12-06', '30:2026-12-07..2026-12-13', '80:2026-12-14..open'],
  'onward mode replaces later ranges with one open-ended range'
);

-- 0% for a week removes the allocation for just that week.
select public.set_week_allocations('2026-12-07', 'week',
  '[{"user_id":"40000000-0000-0000-0000-000000000002","project_id":"e4000000-0000-0000-0000-000000000001","percent":0}]');
select is(
  (select count(*)::int from public.allocations
    where user_id = '40000000-0000-0000-0000-000000000002' and project_id = 'e4000000-0000-0000-0000-000000000001'
      and from_date <= '2026-12-13' and (to_date is null or to_date >= '2026-12-07')),
  0,
  '0% removes the allocation for that week only'
);

-- Refusals (and the whole call rolls back).
select throws_ok(
  $$select public.set_week_allocations('2026-12-08', 'week', '[]')$$,
  '22023', 'The week must start on a Monday.', 'the week must start on a Monday'
);

select throws_ok(
  $$select public.set_week_allocations('2026-12-07', 'month', '[]')$$,
  '22023', 'Choose this week only or from this week onwards.', 'an unknown mode is refused'
);

select throws_ok(
  $$select public.set_week_allocations('2026-12-07', 'week',
      '[{"user_id":"40000000-0000-0000-0000-000000000002","project_id":"e4000000-0000-0000-0000-000000000001","percent":120}]')$$,
  '22023', 'Each allocation must be between 0 and 100 percent.', 'more than 100% is refused'
);

select throws_ok(
  $$select public.set_week_allocations('2026-12-07', 'week',
      '[{"user_id":"40000000-0000-0000-0000-000000000002","project_id":"e4000000-0000-0000-0000-000000000001","percent":50},
        {"user_id":"40000000-0000-0000-0000-000000000002","project_id":"e4000000-0000-0000-0000-000000000002","percent":50}]')$$,
  '42501', null, 'a cell on a project the caller does not administer is refused'
);

select is(
  (select count(*)::int from public.allocations
    where user_id = '40000000-0000-0000-0000-000000000002' and project_id = 'e4000000-0000-0000-0000-000000000001'
      and from_date = '2026-12-07'),
  0,
  'a refused call changes nothing (the allowed cell is rolled back too)'
);

reset role;
do $$ begin perform test_helpers.login('40000000-0000-0000-0000-000000000002'); end $$;  -- dev

select throws_ok(
  $$select public.set_week_allocations('2026-12-07', 'week',
      '[{"user_id":"40000000-0000-0000-0000-000000000002","project_id":"e4000000-0000-0000-0000-000000000002","percent":40}]')$$,
  '42501', null, 'a plain member cannot set allocations'
);

-- Planned limit (default 80%). The check is deferred to commit; tests roll back, so make it
-- immediate here to see it fire.
reset role;
set constraints all immediate;
do $$ begin perform test_helpers.login('40000000-0000-0000-0000-000000000001'); end $$;  -- pm

select lives_ok(
  $$select public.set_week_allocations('2026-12-21', 'week',
      '[{"user_id":"40000000-0000-0000-0000-000000000002","project_id":"e4000000-0000-0000-0000-000000000001","percent":80}]')$$,
  'exactly the planned limit (80%) is allowed'
);

select throws_ok(
  $$select public.set_week_allocations('2026-12-28', 'week',
      '[{"user_id":"40000000-0000-0000-0000-000000000002","project_id":"e4000000-0000-0000-0000-000000000001","percent":85}]')$$,
  '23514', null, 'a total above the planned limit is refused'
);

-- Totals count every project: 50% on PWB (inserted as the service role, which is exempt) + 40% on PWA = 90%.
reset role;
do $$ begin perform set_config('request.jwt.claims', '{}', true); end $$;  -- no auth.uid(): service role
insert into public.allocations (user_id, project_id, percent, from_date, to_date)
values ('40000000-0000-0000-0000-000000000002', 'e4000000-0000-0000-0000-000000000002', 50, '2027-01-04', '2027-01-10');
do $$ begin perform test_helpers.login('40000000-0000-0000-0000-000000000001'); end $$;  -- pm
select throws_ok(
  $$select public.set_week_allocations('2027-01-04', 'week',
      '[{"user_id":"40000000-0000-0000-0000-000000000002","project_id":"e4000000-0000-0000-0000-000000000001","percent":40}]')$$,
  '23514', null, 'the limit counts allocations on other projects, even ones the caller cannot see'
);

select * from finish();
rollback;
