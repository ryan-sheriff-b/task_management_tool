-- pgTAP: migration 0017 – only system admins can delete standup sessions; deletes are audited.
-- Requirements: FR-STD-01, NFR-02, NFR-06.
begin;
select plan(6);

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

-- sys: system admin · pm: admin of DSTA who starts its standup · member: member of DSTA.
insert into auth.users (id, email, aud, role, instance_id) values
  ('47000000-0000-0000-0000-000000000001', 'ds-sys@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('47000000-0000-0000-0000-000000000002', 'ds-pm@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('47000000-0000-0000-0000-000000000003', 'ds-member@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

update public.profiles set global_role = 'system_admin' where id = '47000000-0000-0000-0000-000000000001';

insert into public.projects (id, key, name, client_code) values
  ('e7000000-0000-0000-0000-00000000000a', 'DSTA', 'Delete standup project', 'C-701');

insert into public.project_members (project_id, user_id, project_role) values
  ('e7000000-0000-0000-0000-00000000000a', '47000000-0000-0000-0000-000000000002', 'admin'),
  ('e7000000-0000-0000-0000-00000000000a', '47000000-0000-0000-0000-000000000003', 'member');

insert into public.standup_sessions (id, project_id, date, created_by) values
  ('c7000000-0000-0000-0000-000000000001', 'e7000000-0000-0000-0000-00000000000a', current_date, '47000000-0000-0000-0000-000000000002'),
  ('c7000000-0000-0000-0000-000000000002', null, current_date, '47000000-0000-0000-0000-000000000001');

-- A plain member cannot delete.
do $$ begin perform test_helpers.login('47000000-0000-0000-0000-000000000003'); end $$;
delete from public.standup_sessions where id = 'c7000000-0000-0000-0000-000000000001';
reset role;
select is(
  (select count(*)::int from public.standup_sessions where id = 'c7000000-0000-0000-0000-000000000001'),
  1, 'a project member cannot delete a standup'
);

-- The project admin who started it cannot delete it either.
do $$ begin perform test_helpers.login('47000000-0000-0000-0000-000000000002'); end $$;
delete from public.standup_sessions where id = 'c7000000-0000-0000-0000-000000000001';
reset role;
select is(
  (select count(*)::int from public.standup_sessions where id = 'c7000000-0000-0000-0000-000000000001'),
  1, 'the project admin who started a standup cannot delete it'
);

-- A system admin can delete a project standup and the everyone standup.
do $$ begin perform test_helpers.login('47000000-0000-0000-0000-000000000001'); end $$;
select lives_ok(
  $$delete from public.standup_sessions where id in ('c7000000-0000-0000-0000-000000000001', 'c7000000-0000-0000-0000-000000000002')$$,
  'a system admin can run the delete'
);
reset role;
select is(
  (select count(*)::int from public.standup_sessions
    where id in ('c7000000-0000-0000-0000-000000000001', 'c7000000-0000-0000-0000-000000000002')),
  0, 'both sessions are gone after the system admin deletes them'
);

-- Each delete is audited with the actor.
select is(
  (select count(*)::int from public.audit_log
    where entity = 'standup_sessions' and action = 'delete'
      and actor_id = '47000000-0000-0000-0000-000000000001'
      and entity_id in ('c7000000-0000-0000-0000-000000000001', 'c7000000-0000-0000-0000-000000000002')),
  2, 'each standup delete writes an audit row with the system admin as actor'
);

-- anon has no access at all.
select ok(
  not has_table_privilege('anon', 'public.standup_sessions', 'DELETE'),
  'anon cannot delete standup sessions'
);

select * from finish();
rollback;
