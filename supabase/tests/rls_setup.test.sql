-- pgTAP tests for Block 2: RLS, guards and audit on the setup tables
-- (leave, non_project_time, holidays, audit_log, project standup settings),
-- "lead"/"teammate" semantics after migration 0011 (project admin / shares a project), and the
-- user_directory RPC. Run with `supabase test db`.

begin;
select plan(28);

-- ---------------------------------------------------------------------------
-- Test helper: act as a signed-in user. Call only while the role is postgres (after `reset role`).
-- Created inside this transaction, so the rollback at the end removes it.
-- ---------------------------------------------------------------------------
create schema test_helpers;
create function test_helpers.login(p_uid uuid)
returns void
language plpgsql
as $$
begin
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text,
    true
  );
  perform set_config('role', 'authenticated', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Fixtures (as postgres, which bypasses RLS)
--   sys       system admin
--   pm        admin of P1
--   lead      member of P1, admin of P3 (dev is in P3, so lead "leads" dev)
--   lead2     member of P1
--   dev       member of P1, P2 and P3
--   outsider  admin of P2 only
--   stranger  no projects
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, aud, role, instance_id) values
  ('10000000-0000-0000-0000-000000000001', 'sys@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('10000000-0000-0000-0000-000000000002', 'pm@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('10000000-0000-0000-0000-000000000003', 'lead@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('10000000-0000-0000-0000-000000000004', 'lead2@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('10000000-0000-0000-0000-000000000005', 'dev@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('10000000-0000-0000-0000-000000000006', 'outsider@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('10000000-0000-0000-0000-000000000007', 'stranger@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

update public.profiles set global_role = 'system_admin'
  where id = '10000000-0000-0000-0000-000000000001';

insert into public.projects (id, key, name, client_code) values
  ('b0000000-0000-0000-0000-000000000001', 'PONE', 'Project one', 'C-001'),
  ('b0000000-0000-0000-0000-000000000002', 'PTWO', 'Project two', 'C-002'),
  ('b0000000-0000-0000-0000-000000000003', 'PTHR', 'Project three', 'C-003');

insert into public.project_members (project_id, user_id, project_role) values
  ('b0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', 'admin'),
  ('b0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003', 'member'),
  ('b0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000004', 'member'),
  ('b0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000005', 'member'),
  ('b0000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000006', 'admin'),
  ('b0000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000005', 'member'),
  ('b0000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000003', 'admin'),
  ('b0000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000005', 'member');

insert into public.holidays (location, date, name) values ('IN', '2026-12-25', 'Christmas');

-- ---------------------------------------------------------------------------
-- Schema checks
-- ---------------------------------------------------------------------------
select ok(
  (select bool_and(c.relrowsecurity)
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'),
  'RLS is still enabled on every public table'
);

select ok(
  not has_function_privilege('anon', 'public.user_directory()', 'execute'),
  'anon cannot execute user_directory'
);

-- ---------------------------------------------------------------------------
-- leave (FR-TEAM-03, NFR-07)
-- ---------------------------------------------------------------------------
do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000005'); end $$;  -- dev

select lives_ok(
  $$insert into public.leave (user_id, date, portion)
    values ('10000000-0000-0000-0000-000000000005', current_date + (8 - extract(isodow from current_date)::int) + 0, 1)$$,
  'a member can log their own leave (My Day, migration 0015)'
);

select throws_ok(
  $$insert into public.leave (user_id, date, portion)
    values ('10000000-0000-0000-0000-000000000002', current_date + (8 - extract(isodow from current_date)::int) + 0, 1)$$,
  '42501',
  null,
  'a member cannot log leave for someone else'
);

reset role;
do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000003'); end $$;  -- lead

select lives_ok(
  $$insert into public.leave (user_id, date, portion)
    values ('10000000-0000-0000-0000-000000000005', current_date + (8 - extract(isodow from current_date)::int) + 1, 0.5)$$,
  'a lead can enter half-day leave for a member they lead'
);

reset role;
do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000002'); end $$;  -- pm

select lives_ok(
  $$insert into public.leave (user_id, date, portion)
    values ('10000000-0000-0000-0000-000000000005', current_date + (8 - extract(isodow from current_date)::int) + 2, 1)$$,
  'a PM can enter leave for a member of their project'
);

select throws_ok(
  $$insert into public.leave (user_id, date, portion)
    values ('10000000-0000-0000-0000-000000000007', current_date + (8 - extract(isodow from current_date)::int) + 2, 1)$$,
  '42501',
  null,
  'a PM cannot enter leave for someone outside their projects'
);

reset role;
do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000005'); end $$;  -- dev

select is(
  (select count(*)::int from public.leave where user_id = '10000000-0000-0000-0000-000000000005'),
  3,
  'a member can see their own leave'
);

reset role;
do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000007'); end $$;  -- stranger

select is(
  (select count(*)::int from public.leave),
  0,
  'an unrelated user sees no leave'
);

-- ---------------------------------------------------------------------------
-- Leads and teammates are project roles now (migration 0011, FR-TEAM-01/05/06)
-- ---------------------------------------------------------------------------
select ok(
  not private.is_teammate('10000000-0000-0000-0000-000000000005'),
  'someone in no project is nobody''s teammate'
);
select ok(
  not private.is_team_lead_of('10000000-0000-0000-0000-000000000005'),
  'someone in no project leads nobody'
);

reset role;
do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000005'); end $$;  -- dev

select ok(
  private.is_teammate('10000000-0000-0000-0000-000000000004'),
  'members of the same project are teammates'
);
select ok(
  private.is_teammate('10000000-0000-0000-0000-000000000006'),
  'teammates come from every project you are in'
);
select ok(
  not private.is_team_lead_of('10000000-0000-0000-0000-000000000002'),
  'a member who administers no project leads nobody'
);

reset role;
do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000003'); end $$;  -- lead

select ok(
  private.is_team_lead_of('10000000-0000-0000-0000-000000000005'),
  'the admin of a project the person belongs to counts as their lead'
);
select ok(
  not private.is_team_lead_of('10000000-0000-0000-0000-000000000004'),
  'no shared project that you administer means you are not their lead'
);

-- lead is only a member of P1, so this update affects no rows.
update public.projects set timebox_min = 25 where id = 'b0000000-0000-0000-0000-000000000001';

reset role;
select is(
  (select timebox_min from public.projects where id = 'b0000000-0000-0000-0000-000000000001'),
  15,
  'a project member who is not its admin cannot change its standup settings'
);

do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000002'); end $$;  -- pm

update public.projects set timebox_min = 20 where id = 'b0000000-0000-0000-0000-000000000001';
select is(
  (select timebox_min from public.projects where id = 'b0000000-0000-0000-0000-000000000001'),
  20,
  'a project admin can change the project''s standup timebox'
);

select throws_ok(
  $$insert into public.project_members (project_id, user_id, project_role)
    values ('b0000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000007', 'member')$$,
  '42501',
  null,
  'a project admin cannot add people to a project they do not administer'
);

reset role;
do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000001'); end $$;  -- sys

select throws_ok(
  $$update public.projects set timebox_min = 1 where id = 'b0000000-0000-0000-0000-000000000001'$$,
  '23514',
  null,
  'a standup timebox must be between 5 and 120 minutes'
);

-- ---------------------------------------------------------------------------
-- non_project_time and holidays
-- ---------------------------------------------------------------------------
reset role;
do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000005'); end $$;  -- dev

select lives_ok(
  $$insert into public.non_project_time (user_id, date, category, hours, title)
    values ('10000000-0000-0000-0000-000000000005', '2026-12-01', 'training', 2, 'Training')$$,
  'a user can log their own non-project time'
);

select throws_ok(
  $$insert into public.non_project_time (user_id, date, category, hours, title)
    values ('10000000-0000-0000-0000-000000000003', '2026-12-01', 'training', 2, 'Training')$$,
  '42501',
  null,
  'a user cannot log non-project time for someone else'
);

select is((select count(*)::int from public.holidays where date = '2026-12-25'), 1, 'any signed-in user can read holidays');

select throws_ok(
  $$insert into public.holidays (location, date, name) values ('IN', '2026-12-26', 'Extra')$$,
  '42501',
  null,
  'a non-admin cannot add a holiday'
);

-- ---------------------------------------------------------------------------
-- user_directory RPC
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::int from public.user_directory()),
  0,
  'a plain member cannot browse the company directory'
);

reset role;
do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000002'); end $$;  -- pm

select ok(
  (select count(*)::int from public.user_directory()) >= 7,
  'a project admin can browse the whole directory to add members'
);

-- ---------------------------------------------------------------------------
-- audit_log (NFR-06)
-- ---------------------------------------------------------------------------
select is((select count(*)::int from public.audit_log), 0, 'a non-sysadmin cannot read the audit log');

reset role;
do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000001'); end $$;  -- sys
update public.profiles set global_role = 'system_admin' where id = '10000000-0000-0000-0000-000000000007';

reset role;

select is(
  (select array_agg(k order by k) from (
     select jsonb_object_keys(detail -> 'after') as k
     from public.audit_log
     where entity = 'profiles' and actor_id = '10000000-0000-0000-0000-000000000001'
   ) keys),
  array['global_role'],
  'a role change is audited with only the role (no other profile data)'
);

select * from finish();
rollback;
