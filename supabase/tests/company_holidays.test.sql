-- pgTAP: migration 0028 – company public holidays. Requirements: FR-TEAM-04, FR-AVL-01, NFR-06.
begin;
select plan(7);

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

-- Next Monday and Saturday from today: always in the future, fixed weekdays.
create function test_helpers.next_monday() returns date language sql stable
as $$ select current_date + (8 - extract(isodow from current_date)::int) $$;
grant usage on schema test_helpers to authenticated;
grant execute on function test_helpers.next_monday() to authenticated;

insert into auth.users (id, email, aud, role, instance_id) values
  ('28000000-0000-0000-0000-000000000001', 'hol-sys@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('28000000-0000-0000-0000-000000000002', 'hol-user@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
update public.profiles set global_role = 'system_admin' where id = '28000000-0000-0000-0000-000000000001';

select is(
  (select location from public.profiles where id = '28000000-0000-0000-0000-000000000002'),
  'IN', 'new people are in India (company holidays apply to them)'
);

-- A plain user cannot add holidays (RLS: zero rows / denied).
do $$ begin perform test_helpers.login('28000000-0000-0000-0000-000000000002'); end $$;
select throws_ok(
  $$insert into public.holidays (location, date, name) values ('IN', test_helpers.next_monday(), 'Not allowed')$$,
  '42501', null, 'a user cannot add a holiday'
);
reset role;

do $$ begin perform test_helpers.login('28000000-0000-0000-0000-000000000001'); end $$;
select lives_ok(
  $$insert into public.holidays (location, date, name) values ('IN', test_helpers.next_monday(), 'Test holiday')$$,
  'a system admin can add a holiday'
);
select throws_ok(
  $$insert into public.holidays (location, date, name) values ('IN', test_helpers.next_monday() + 5, 'Saturday')$$,
  '23514', null, 'a holiday cannot be on a weekend'
);
select throws_ok(
  $$insert into public.holidays (location, date, name) values ('IN', test_helpers.next_monday() + 1, '   ')$$,
  '23514', null, 'a holiday needs a name'
);
reset role;

select is(
  (select count(*)::int from public.audit_log
    where entity = 'holidays' and action = 'insert'
      and entity_id = 'IN:' || test_helpers.next_monday()::text
      and actor_id = '28000000-0000-0000-0000-000000000001'),
  1, 'adding a holiday is audited with the system admin as actor'
);

-- Capacity sees it: the holiday is in the person's availability inputs for that week.
do $$ begin perform test_helpers.login('28000000-0000-0000-0000-000000000002'); end $$;
select ok(
  (select data -> 'holidays' @> to_jsonb(array[test_helpers.next_monday()::text])
     from public.availability_inputs(array['28000000-0000-0000-0000-000000000002'::uuid],
                                     test_helpers.next_monday(), test_helpers.next_monday() + 4)),
  'the holiday reaches the availability inputs, so capacity skips it'
);
reset role;

select * from finish();
rollback;
