-- pgTAP tests for Block 2: RLS, guards and audit on the setup tables
-- (allocations, leave, non_project_time, holidays, audit_log, project standup settings),
-- "lead"/"teammate" semantics after migration 0011 (project admin / shares a project), and the
-- user_directory / allocation_intervals RPCs. Run with `supabase test db`.

begin;
select plan(41);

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

-- dev is 50% on P2 (a project pm is not in).
insert into public.allocations (id, user_id, project_id, percent, from_date) values
  ('d0000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000005', 'b0000000-0000-0000-0000-000000000002', 50, '2026-12-01');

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

select ok(
  not has_function_privilege('anon', 'public.allocation_intervals(uuid[])', 'execute'),
  'anon cannot execute allocation_intervals'
);

-- ---------------------------------------------------------------------------
-- allocations (FR-TEAM-02)
-- ---------------------------------------------------------------------------
do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000005'); end $$;  -- dev

select throws_ok(
  $$insert into public.allocations (user_id, project_id, percent, from_date)
    values ('10000000-0000-0000-0000-000000000005', 'b0000000-0000-0000-0000-000000000001', 100, '2026-12-01')$$,
  '42501',
  null,
  'a project member cannot create an allocation'
);

reset role;
do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000002'); end $$;  -- pm

select lives_ok(
  $$insert into public.allocations (id, user_id, project_id, percent, from_date)
    values ('d0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000005',
            'b0000000-0000-0000-0000-000000000001', 60, '2026-12-01')$$,
  'a project admin can allocate a project member'
);

select throws_ok(
  $$insert into public.allocations (user_id, project_id, percent, from_date)
    values ('10000000-0000-0000-0000-000000000007', 'b0000000-0000-0000-0000-000000000001', 50, '2026-12-01')$$,
  '23514',
  'the person must be a member of the project before they can be allocated',
  'an allocation for a non-member is refused'
);

select is(
  (select count(*)::int from public.allocations where user_id = '10000000-0000-0000-0000-000000000005'),
  1,
  'a PM sees allocation rows only for their own project'
);

select is(
  (select sum(percent)::int from public.allocation_intervals(array['10000000-0000-0000-0000-000000000005'::uuid])),
  110,
  'allocation_intervals returns the total across all projects (60 + 50) so the PM can flag > 100%'
);

select is(
  (select count(*)::int from public.allocation_intervals(array['10000000-0000-0000-0000-000000000007'::uuid])),
  0,
  'allocation_intervals returns nothing for a person the caller may not view'
);

reset role;
do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000003'); end $$;  -- lead

update public.allocations set percent = 50 where id = 'd0000000-0000-0000-0000-000000000001';

select is(
  (select percent::int from public.allocations where id = 'd0000000-0000-0000-0000-000000000001'),
  50,
  'a lead (admin of another project the member is in) can change the member''s allocation percent'
);

select throws_ok(
  $$update public.allocations set user_id = '10000000-0000-0000-0000-000000000004'
    where id = 'd0000000-0000-0000-0000-000000000001'$$,
  '42501',
  'only project administrators can move an allocation to another person or project',
  'a lead cannot move an allocation to another person'
);

delete from public.allocations where id = 'd0000000-0000-0000-0000-000000000001';

reset role;
select is(
  (select count(*)::int from public.allocations where id = 'd0000000-0000-0000-0000-000000000001'),
  1,
  'a lead cannot delete an allocation (delete affects no rows)'
);


do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000005'); end $$;  -- dev

update public.allocations set percent = 100 where id = 'd0000000-0000-0000-0000-000000000001';

reset role;
select is(
  (select percent::int from public.allocations where id = 'd0000000-0000-0000-0000-000000000001'),
  50,
  'a member cannot change their own allocation (update affects no rows)'
);

-- ---------------------------------------------------------------------------
-- leave (FR-TEAM-03, NFR-07)
-- ---------------------------------------------------------------------------
do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000005'); end $$;  -- dev

select throws_ok(
  $$insert into public.leave (user_id, date, portion)
    values ('10000000-0000-0000-0000-000000000005', '2026-12-02', 1)$$,
  '42501',
  null,
  'a member cannot enter leave (the lead or PM does)'
);

reset role;
do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000003'); end $$;  -- lead

select lives_ok(
  $$insert into public.leave (user_id, date, portion)
    values ('10000000-0000-0000-0000-000000000005', '2026-12-02', 0.5)$$,
  'a lead can enter half-day leave for a member they lead'
);

reset role;
do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000002'); end $$;  -- pm

select lives_ok(
  $$insert into public.leave (user_id, date, portion)
    values ('10000000-0000-0000-0000-000000000005', '2026-12-03', 1)$$,
  'a PM can enter leave for a member of their project'
);

select throws_ok(
  $$insert into public.leave (user_id, date, portion)
    values ('10000000-0000-0000-0000-000000000007', '2026-12-03', 1)$$,
  '42501',
  null,
  'a PM cannot enter leave for someone outside their projects'
);

reset role;
do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000005'); end $$;  -- dev

select is(
  (select count(*)::int from public.leave where user_id = '10000000-0000-0000-0000-000000000005'),
  2,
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
  $$insert into public.non_project_time (user_id, date, category, hours)
    values ('10000000-0000-0000-0000-000000000005', '2026-12-01', 'training', 2)$$,
  'a user can log their own non-project time'
);

select throws_ok(
  $$insert into public.non_project_time (user_id, date, category, hours)
    values ('10000000-0000-0000-0000-000000000003', '2026-12-01', 'training', 2)$$,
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
select ok(
  exists (
    select 1 from public.audit_log
    where entity = 'allocations' and action = 'insert'
      and entity_id = 'd0000000-0000-0000-0000-000000000001'
      and actor_id = '10000000-0000-0000-0000-000000000002'
  ),
  'creating an allocation writes an audit row with the actor'
);

select is(
  (select array_agg(k order by k) from (
     select jsonb_object_keys(detail -> 'after') as k
     from public.audit_log
     where entity = 'profiles' and actor_id = '10000000-0000-0000-0000-000000000001'
   ) keys),
  array['global_role'],
  'a role change is audited with only the role (no other profile data)'
);

-- Removing a member removes their allocations on that project (FK cascade), and is audited.
do $$ begin perform test_helpers.login('10000000-0000-0000-0000-000000000002'); end $$;  -- pm
delete from public.project_members
  where project_id = 'b0000000-0000-0000-0000-000000000001'
    and user_id = '10000000-0000-0000-0000-000000000005';

reset role;
select is(
  (select count(*)::int from public.allocations where id = 'd0000000-0000-0000-0000-000000000001'),
  0,
  'removing a project member removes their allocation on that project'
);

select ok(
  exists (
    select 1 from public.audit_log
    where entity = 'allocations' and action = 'delete'
      and entity_id = 'd0000000-0000-0000-0000-000000000001'
      and actor_id = '10000000-0000-0000-0000-000000000002'
  ),
  'the cascaded allocation delete is audited with the actor'
);

select * from finish();
rollback;
