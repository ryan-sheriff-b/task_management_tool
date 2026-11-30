-- pgTAP tests for the Block 1 core schema: RLS visibility, write guards, grants and the
-- before-user-created hook. Run with `supabase test db`.

begin;
select plan(19);

-- ---------------------------------------------------------------------------
-- Fixtures (run as postgres, which bypasses RLS)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, aud, role, instance_id) values
  ('11111111-1111-1111-1111-111111111111', 'alice@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('22222222-2222-2222-2222-222222222222', 'bob@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

insert into public.projects (id, key, name, client_code) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'PAY', 'Payments', 'CLI-A'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'RTL', 'Rocketlane pilot', 'CLI-B');

-- Alice is a member of project 1 only. Bob is an admin of project 2.
insert into public.project_members (project_id, user_id, project_role) values
  ('aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'member'),
  ('aaaaaaaa-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222', 'admin');

-- ---------------------------------------------------------------------------
-- Schema-level checks
-- ---------------------------------------------------------------------------
select ok(
  (select bool_and(c.relrowsecurity)
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'),
  'RLS is enabled on every public table'
);

select is(
  (select name from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  'alice',
  'handle_new_user creates a profile from the email when no name is supplied'
);

select ok(
  not has_function_privilege('authenticated', 'public.hook_before_user_created(jsonb)', 'execute'),
  'authenticated cannot execute the auth hook directly'
);

-- ---------------------------------------------------------------------------
-- before-user-created hook
-- ---------------------------------------------------------------------------
select ok(
  public.hook_before_user_created('{"user":{"email":"x@evil.com"}}'::jsonb) ? 'error',
  'hook returns an error object for a foreign domain'
);

select is(
  public.hook_before_user_created('{"user":{"email":"x@evil.com"}}'::jsonb) -> 'error' ->> 'http_code',
  '403',
  'hook error for a foreign domain carries http_code 403'
);

select is(
  public.hook_before_user_created('{"user":{"email":"x@standuphub.test"}}'::jsonb),
  '{}'::jsonb,
  'hook allows a company domain'
);

select is(
  public.hook_before_user_created('{"user":{"email":"X@STANDUPHUB.TEST"}}'::jsonb),
  '{}'::jsonb,
  'hook matches the company domain case-insensitively'
);

select ok(
  public.hook_before_user_created('{"user":{"email":"a@standuphub.test@evil.com"}}'::jsonb) ? 'error',
  'hook judges the domain after the last @ (no suffix spoofing)'
);

select ok(
  public.hook_before_user_created('{"user":{"email":"no-at-sign"}}'::jsonb) ? 'error',
  'hook rejects an email with no domain'
);

-- ---------------------------------------------------------------------------
-- RLS as Alice (authenticated member of project 1)
-- ---------------------------------------------------------------------------
set local role authenticated;
do $$
begin
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'role', 'authenticated')::text,
    true
  );
end
$$;

select is(
  (select count(*)::int from public.projects),
  1,
  'member sees exactly the project they belong to'
);

select is(
  (select count(*)::int from public.projects where id = 'aaaaaaaa-0000-0000-0000-000000000002'),
  0,
  'member sees zero rows of a project they are not in'
);

select is(
  (select count(*)::int from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  1,
  'user can read their own profile'
);

select is(
  (select count(*)::int from public.profiles where id = '22222222-2222-2222-2222-222222222222'),
  0,
  'user cannot read a profile outside their shared projects and teams'
);

select throws_ok(
  $$insert into public.projects (key, name, client_code) values ('NEWP', 'New project', 'CLI-C')$$,
  '42501',
  'new row violates row-level security policy for table "projects"',
  'member cannot create a project'
);

select throws_ok(
  $$update public.profiles set global_role = 'system_admin' where id = '11111111-1111-1111-1111-111111111111'$$,
  '42501',
  'only system administrators can change role, working hours or location',
  'user cannot change their own global_role'
);

select lives_ok(
  $$update public.profiles set name = 'Alice Example' where id = '11111111-1111-1111-1111-111111111111'$$,
  'user can update their own non-role profile fields'
);

select is(
  (select global_role::text from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  'user',
  'global_role is unchanged after the rejected self-promotion'
);

select throws_ok(
  $$insert into public.audit_log (action, entity) values ('forged', 'projects')$$,
  '42501',
  'permission denied for table audit_log',
  'authenticated user cannot insert into audit_log'
);

-- ---------------------------------------------------------------------------
-- anon: no table access at all
-- ---------------------------------------------------------------------------
set local role anon;
do $$
begin
  perform set_config('request.jwt.claims', '', true);
end
$$;

select throws_ok(
  $$select count(*) from public.projects$$,
  '42501',
  'permission denied for table projects',
  'anon cannot read projects (no table privilege, so no rows)'
);

select * from finish();
rollback;
