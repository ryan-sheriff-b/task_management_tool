-- pgTAP: migration 0011 – standup sessions belong to one project, or to everyone (project_id null).
-- Project admins start their project's standup; system admins start the everyone standup.
-- Requirements: FR-STD-01, FR-STD-07, NFR-02.
begin;
select plan(10);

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

-- sys: system admin · pm: admin of PSTA · member: member of PSTA · outsider: admin of PSTB only.
insert into auth.users (id, email, aud, role, instance_id) values
  ('41000000-0000-0000-0000-000000000001', 'ps-sys@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('41000000-0000-0000-0000-000000000002', 'ps-pm@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('41000000-0000-0000-0000-000000000003', 'ps-member@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('41000000-0000-0000-0000-000000000004', 'ps-outsider@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

update public.profiles set global_role = 'system_admin' where id = '41000000-0000-0000-0000-000000000001';

insert into public.projects (id, key, name, client_code) values
  ('e4000000-0000-0000-0000-00000000000a', 'PSTA', 'Standup project A', 'C-401'),
  ('e4000000-0000-0000-0000-00000000000b', 'PSTB', 'Standup project B', 'C-402');

insert into public.project_members (project_id, user_id, project_role) values
  ('e4000000-0000-0000-0000-00000000000a', '41000000-0000-0000-0000-000000000002', 'admin'),
  ('e4000000-0000-0000-0000-00000000000a', '41000000-0000-0000-0000-000000000003', 'member'),
  ('e4000000-0000-0000-0000-00000000000b', '41000000-0000-0000-0000-000000000004', 'admin');

-- Starting sessions
do $$ begin perform test_helpers.login('41000000-0000-0000-0000-000000000002'); end $$;  -- pm

select lives_ok(
  $$insert into public.standup_sessions (id, project_id, date, created_by)
    values ('c4000000-0000-0000-0000-000000000001', 'e4000000-0000-0000-0000-00000000000a', current_date,
            '41000000-0000-0000-0000-000000000002')$$,
  'a project admin can start a standup for their project'
);

select throws_ok(
  $$insert into public.standup_sessions (project_id, date, created_by)
    values (null, current_date, '41000000-0000-0000-0000-000000000002')$$,
  '42501', null, 'a project admin cannot start the everyone standup'
);

reset role;
do $$ begin perform test_helpers.login('41000000-0000-0000-0000-000000000003'); end $$;  -- member

select throws_ok(
  $$insert into public.standup_sessions (project_id, date, created_by)
    values ('e4000000-0000-0000-0000-00000000000a', current_date, '41000000-0000-0000-0000-000000000003')$$,
  '42501', null, 'a plain project member cannot start a standup'
);

reset role;
do $$ begin perform test_helpers.login('41000000-0000-0000-0000-000000000001'); end $$;  -- sys

select lives_ok(
  $$insert into public.standup_sessions (id, project_id, date, created_by)
    values ('c4000000-0000-0000-0000-000000000002', null, current_date, '41000000-0000-0000-0000-000000000001')$$,
  'a system admin can start the everyone standup (no project)'
);

select is(
  (select count(*)::int from public.standup_sessions where id = 'c4000000-0000-0000-0000-000000000001'),
  1, 'a system admin can read any project standup'
);

-- Reading sessions
reset role;
do $$ begin perform test_helpers.login('41000000-0000-0000-0000-000000000003'); end $$;  -- member

select is(
  (select count(*)::int from public.standup_sessions where id = 'c4000000-0000-0000-0000-000000000001'),
  1, 'a project member can read their project''s standup'
);

select is(
  (select count(*)::int from public.standup_sessions where id = 'c4000000-0000-0000-0000-000000000002'),
  0, 'a plain member cannot read the everyone standup'
);

reset role;
do $$ begin perform test_helpers.login('41000000-0000-0000-0000-000000000004'); end $$;  -- outsider

select is(
  (select count(*)::int from public.standup_sessions where id = 'c4000000-0000-0000-0000-000000000001'),
  0, 'someone outside the project cannot read its standup'
);

select is(
  (select count(*)::int from public.standup_sessions where id = 'c4000000-0000-0000-0000-000000000002'),
  0, 'a project admin cannot read the everyone standup (system admins only)'
);

-- The project of a session is fixed once it exists (the starter may update the session).
reset role;
do $$ begin perform test_helpers.login('41000000-0000-0000-0000-000000000002'); end $$;  -- pm
update public.standup_sessions set project_id = 'e4000000-0000-0000-0000-00000000000b'
  where id = 'c4000000-0000-0000-0000-000000000001';

reset role;
select is(
  (select project_id from public.standup_sessions where id = 'c4000000-0000-0000-0000-000000000001'),
  'e4000000-0000-0000-0000-00000000000a'::uuid,
  'a session cannot be moved to another project'
);

select * from finish();
rollback;
