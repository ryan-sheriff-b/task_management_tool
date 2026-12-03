-- pgTAP: migrations 0023 (archive projects and people) and 0024 (planned limit enforced in the
-- database). Requirements: FR-TEAM-01/02, FR-PROJ-01, FR-ITEM-01/02, FR-AVL-02, NFR-02, NFR-06.
begin;
select plan(20);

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

-- sys: system admin · lead: admin of APLA/APLB · dev: member of both · dev2: member of APLA.
insert into auth.users (id, email, aud, role, instance_id) values
  ('23000000-0000-0000-0000-000000000001', 'apl-sys@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('23000000-0000-0000-0000-000000000002', 'apl-lead@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('23000000-0000-0000-0000-000000000003', 'apl-dev@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('23000000-0000-0000-0000-000000000004', 'apl-dev2@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
update public.profiles set global_role = 'system_admin' where id = '23000000-0000-0000-0000-000000000001';
-- Fixed time zone so "this week" is predictable for the person.
update public.profiles set timezone = 'UTC' where id::text like '23000000%';

insert into public.projects (id, key, name, client_code, default_estimate_h) values
  ('23e00000-0000-0000-0000-00000000000a', 'APLA', 'Archive and limit A', 'C-2301', 4),
  ('23e00000-0000-0000-0000-00000000000b', 'APLB', 'Archive and limit B', 'C-2302', 4);
insert into public.project_members (project_id, user_id, project_role) values
  ('23e00000-0000-0000-0000-00000000000a', '23000000-0000-0000-0000-000000000002', 'admin'),
  ('23e00000-0000-0000-0000-00000000000b', '23000000-0000-0000-0000-000000000002', 'admin'),
  ('23e00000-0000-0000-0000-00000000000a', '23000000-0000-0000-0000-000000000003', 'member'),
  ('23e00000-0000-0000-0000-00000000000b', '23000000-0000-0000-0000-000000000003', 'member'),
  ('23e00000-0000-0000-0000-00000000000a', '23000000-0000-0000-0000-000000000004', 'member');

-- ===========================================================================
-- 0024 planned limit. dev: 9 h x 5 days = 45 h this week, 80% = 36 h. Undated tasks count now.
-- ===========================================================================
do $$ begin perform test_helpers.login('23000000-0000-0000-0000-000000000002'); end $$;
select lives_ok(
  $$insert into public.work_items (id, project_id, title, assignee_id, stage, estimate_h) values
      ('23a00000-0000-0000-0000-000000000001', '23e00000-0000-0000-0000-00000000000a', 'Big', '23000000-0000-0000-0000-000000000003', 4, 30)$$,
  'a task within the limit can be assigned (30 of 45 h)'
);
select throws_ok(
  $$insert into public.work_items (project_id, title, assignee_id, stage, estimate_h) values
      ('23e00000-0000-0000-0000-00000000000b', 'Too much', '23000000-0000-0000-0000-000000000003', 4, 7)$$,
  '23514', 'this would take the person past their planned limit for that week',
  'a task taking the person past 80% is refused, counting other projects too (37 > 36 h)'
);
select lives_ok(
  $$insert into public.work_items (id, project_id, title, assignee_id, stage, estimate_h) values
      ('23a00000-0000-0000-0000-000000000002', '23e00000-0000-0000-0000-00000000000b', 'Backlog idea', '23000000-0000-0000-0000-000000000003', 1, 20)$$,
  'a Backlog task adds no load and is always allowed'
);
select throws_ok(
  $$update public.work_items set stage = 2 where id = '23a00000-0000-0000-0000-000000000002'$$,
  '23514', 'this would take the person past their planned limit for that week',
  'moving it out of Backlog is refused when it would exceed the limit'
);
select lives_ok(
  $$update public.work_items set estimate_h = 6 where id = '23a00000-0000-0000-0000-000000000002'$$,
  'editing a Backlog task estimate is allowed'
);
select lives_ok(
  $$update public.work_items set stage = 2 where id = '23a00000-0000-0000-0000-000000000002'$$,
  'moving it into a phase is allowed when it stays within the limit (36 of 36 h)'
);
select lives_ok(
  $$update public.work_items set estimate_h = 20 where id = '23a00000-0000-0000-0000-000000000001'$$,
  'lowering an estimate is never blocked'
);
select lives_ok(
  $$update public.work_items set due_date = current_date + 21 where id = '23a00000-0000-0000-0000-000000000001'$$,
  'moving a due date into an empty future week is allowed'
);
reset role;

-- The assignee cannot get around the limit by raising their own estimate through the API.
update public.work_items set due_date = null where id = '23a00000-0000-0000-0000-000000000001';
do $$ begin perform test_helpers.login('23000000-0000-0000-0000-000000000003'); end $$;
select throws_ok(
  $$update public.work_items set estimate_h = 40 where id = '23a00000-0000-0000-0000-000000000001'$$,
  '23514', 'this would take the person past their planned limit for that week',
  'the assignee cannot raise their own estimate past the limit'
);
reset role;

select lives_ok(
  $$insert into public.work_items (project_id, title, assignee_id, stage, estimate_h) values
      ('23e00000-0000-0000-0000-00000000000a', 'Seeded', '23000000-0000-0000-0000-000000000003', 4, 50)$$,
  'the service role / seed is not checked'
);

-- ===========================================================================
-- 0023 archive: projects.
-- ===========================================================================
do $$ begin perform test_helpers.login('23000000-0000-0000-0000-000000000002'); end $$;
select throws_ok(
  $$update public.projects set archived_at = now() where id = '23e00000-0000-0000-0000-00000000000b'$$,
  '42501', 'only system administrators can archive or restore a project',
  'a Lead cannot archive a project (only system admins)'
);
reset role;

do $$ begin perform test_helpers.login('23000000-0000-0000-0000-000000000001'); end $$;
update public.projects set archived_at = now() where id = '23e00000-0000-0000-0000-00000000000b';
reset role;
select ok(
  exists (select 1 from public.audit_log where entity = 'projects' and action = 'archive'
          and entity_id = '23e00000-0000-0000-0000-00000000000b'
          and actor_id = '23000000-0000-0000-0000-000000000001'),
  'archiving a project is audited with the system admin as actor'
);

do $$ begin perform test_helpers.login('23000000-0000-0000-0000-000000000002'); end $$;
select throws_ok(
  $$insert into public.work_items (project_id, title, assignee_id, stage, estimate_h) values
      ('23e00000-0000-0000-0000-00000000000b', 'New', null, 2, 1)$$,
  '42501', 'this project is archived; restore it first', 'no new tasks in an archived project'
);
select throws_ok(
  $$update public.work_items set title = 'Renamed' where id = '23a00000-0000-0000-0000-000000000002'$$,
  '42501', 'this project is archived; restore it first', 'tasks of an archived project are frozen'
);
select throws_ok(
  $$insert into public.project_members (project_id, user_id, project_role) values
      ('23e00000-0000-0000-0000-00000000000b', '23000000-0000-0000-0000-000000000004', 'member')$$,
  '42501', 'this project is archived; restore it first', 'no members can be added to an archived project'
);
reset role;
select is(
  (select count(*)::int from public.work_items where project_id = '23e00000-0000-0000-0000-00000000000b'),
  1, 'existing tasks of an archived project are kept'
);

-- ===========================================================================
-- 0023 archive: people.
-- ===========================================================================
do $$ begin perform test_helpers.login('23000000-0000-0000-0000-000000000001'); end $$;
update public.profiles set archived_at = now() where id = '23000000-0000-0000-0000-000000000003';
reset role;
select is(
  (select count(*)::int from public.project_members
    where user_id = '23000000-0000-0000-0000-000000000003'
      and project_id = '23e00000-0000-0000-0000-00000000000a'),
  0, 'an archived person leaves every active project'
);
select is(
  (select count(*)::int from public.work_items
    where project_id = '23e00000-0000-0000-0000-00000000000a'
      and assignee_id = '23000000-0000-0000-0000-000000000003' and status <> 'done'),
  0, 'their open tasks in active projects are unassigned'
);
select is(
  (select assignee_id from public.work_items where id = '23a00000-0000-0000-0000-000000000002'),
  '23000000-0000-0000-0000-000000000003'::uuid, 'tasks in an archived project keep their assignee (frozen)'
);

do $$ begin perform test_helpers.login('23000000-0000-0000-0000-000000000002'); end $$;
select throws_ok(
  $$insert into public.project_members (project_id, user_id, project_role) values
      ('23e00000-0000-0000-0000-00000000000a', '23000000-0000-0000-0000-000000000003', 'member')$$,
  '23514', 'that person is archived and cannot be added to a project', 'an archived person cannot be added to a project'
);
reset role;

select * from finish();
rollback;
