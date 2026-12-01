begin;
select plan(6);

insert into auth.users (id, email, aud, role, instance_id) values
  ('20000000-0000-0000-0000-000000000001', 'sys@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('20000000-0000-0000-0000-000000000002', 'dev@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
update public.profiles set global_role = 'system_admin' where id = '20000000-0000-0000-0000-000000000001';

-- developer persona
select set_config('request.jwt.claims', json_build_object('sub', '20000000-0000-0000-0000-000000000002', 'role', 'authenticated')::text, true);
set local role authenticated;

select lives_ok($$update public.profiles set name = 'Dev Renamed' where id = '20000000-0000-0000-0000-000000000002'$$,
  'a user can still edit their own name');
select throws_ok($$update public.profiles set hours_per_day = 2 where id = '20000000-0000-0000-0000-000000000002'$$,
  '42501', null, 'a user cannot change their own working hours');
select throws_ok($$update public.profiles set email = 'x@standuphub.test' where id = '20000000-0000-0000-0000-000000000002'$$,
  '42501', null, 'email cannot be changed through the API');

-- system admin persona
reset role;
select set_config('request.jwt.claims', json_build_object('sub', '20000000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
set local role authenticated;

select lives_ok(
  $$update public.profiles set global_role = 'system_admin'
    where id = '20000000-0000-0000-0000-000000000002'$$,
  'a system admin can change another user''s role (hours are fixed at 9 since migration 0021)');

reset role;
select is(
  (select global_role::text from public.profiles where id = '20000000-0000-0000-0000-000000000002'),
  'system_admin', 'the role change is stored (not silently filtered by RLS)');
select ok(
  exists (select 1 from public.audit_log where entity = 'profiles'
          and actor_id = '20000000-0000-0000-0000-000000000001'
          and entity_id = '20000000-0000-0000-0000-000000000002'),
  'the role change is written to audit_log with the admin as actor');

select * from finish();
rollback;
