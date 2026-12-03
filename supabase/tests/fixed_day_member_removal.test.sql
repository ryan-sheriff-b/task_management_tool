-- pgTAP: migrations 0021 (everyone works 9 h/day) and 0022 (removing a member unassigns their open
-- tasks in that project). Requirements: FR-AVL-01/02, FR-TEAM-02, FR-ITEM-02, FR-HIST-04.
begin;
select plan(9);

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

-- sys: system admin · lead: admin of FDMA · dev: member of FDMA and FDMB.
insert into auth.users (id, email, aud, role, instance_id) values
  ('21000000-0000-0000-0000-000000000001', 'fdm-sys@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('21000000-0000-0000-0000-000000000002', 'fdm-lead@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('21000000-0000-0000-0000-000000000003', 'fdm-dev@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

update public.profiles set global_role = 'system_admin' where id = '21000000-0000-0000-0000-000000000001';

-- 0021: new profiles get 9 h and nobody can set other hours.
select is(
  (select hours_per_day from public.profiles where id = '21000000-0000-0000-0000-000000000003'),
  9.00::numeric(4,2), 'a new profile works 9 h a day'
);
select throws_ok(
  $$update public.profiles set hours_per_day = 7.5 where id = '21000000-0000-0000-0000-000000000003'$$,
  '23514', null, 'hours per day cannot be set to anything but 9 (even by the service role)'
);
do $$ begin perform test_helpers.login('21000000-0000-0000-0000-000000000001'); end $$;
select throws_ok(
  $$update public.profiles set hours_per_day = 8 where id = '21000000-0000-0000-0000-000000000003'$$,
  '23514', null, 'a system admin cannot set other hours per person'
);
reset role;

-- 0022 setup.
insert into public.projects (id, key, name, client_code) values
  ('21e00000-0000-0000-0000-00000000000a', 'FDMA', 'Member removal A', 'C-2101'),
  ('21e00000-0000-0000-0000-00000000000b', 'FDMB', 'Member removal B', 'C-2102');

insert into public.project_members (project_id, user_id, project_role) values
  ('21e00000-0000-0000-0000-00000000000a', '21000000-0000-0000-0000-000000000002', 'admin'),
  ('21e00000-0000-0000-0000-00000000000a', '21000000-0000-0000-0000-000000000003', 'member'),
  ('21e00000-0000-0000-0000-00000000000b', '21000000-0000-0000-0000-000000000003', 'member');

insert into public.work_items (id, project_id, title, assignee_id, stage, estimate_h) values
  ('21a00000-0000-0000-0000-000000000001', '21e00000-0000-0000-0000-00000000000a', 'Open A', '21000000-0000-0000-0000-000000000003', 3, 2),
  ('21a00000-0000-0000-0000-000000000002', '21e00000-0000-0000-0000-00000000000a', 'Done A', '21000000-0000-0000-0000-000000000003', 3, 2),
  ('21a00000-0000-0000-0000-000000000003', '21e00000-0000-0000-0000-00000000000b', 'Open B', '21000000-0000-0000-0000-000000000003', 3, 2);
update public.work_items set status = 'done' where id = '21a00000-0000-0000-0000-000000000002';

-- The Lead of A removes dev from A.
do $$ begin perform test_helpers.login('21000000-0000-0000-0000-000000000002'); end $$;
select lives_ok(
  $$delete from public.project_members
      where project_id = '21e00000-0000-0000-0000-00000000000a' and user_id = '21000000-0000-0000-0000-000000000003'$$,
  'the Lead can remove a member who has open tasks'
);
reset role;

select is(
  (select assignee_id from public.work_items where id = '21a00000-0000-0000-0000-000000000001'),
  null::uuid, 'the removed member''s open task in that project is unassigned'
);
select is(
  (select assignee_id from public.work_items where id = '21a00000-0000-0000-0000-000000000002'),
  '21000000-0000-0000-0000-000000000003'::uuid, 'their completed task keeps its assignee'
);
select is(
  (select assignee_id from public.work_items where id = '21a00000-0000-0000-0000-000000000003'),
  '21000000-0000-0000-0000-000000000003'::uuid, 'their tasks in other projects are untouched'
);
select is(
  (select count(*)::int from public.item_events
    where work_item_id = '21a00000-0000-0000-0000-000000000001'
      and event_type = 'assignee_changed'
      and actor_id = '21000000-0000-0000-0000-000000000002'),
  1, 'the unassignment is in the task history with the Lead as actor'
);
select is(
  (select count(*)::int from public.project_members
    where project_id = '21e00000-0000-0000-0000-00000000000a' and user_id = '21000000-0000-0000-0000-000000000003'),
  0, 'the membership is gone'
);

select * from finish();
rollback;
