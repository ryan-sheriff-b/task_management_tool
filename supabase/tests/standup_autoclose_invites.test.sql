-- pgTAP: migrations 0026 (company time zone) and 0027 (standups auto-close and run one at a time;
-- only system admins invite). Requirements: FR-UPD-01, FR-STD-01/05, FR-TEAM-01, NFR-06.
begin;
select plan(13);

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

-- sys: system admin · lead: admin of SACA · far: member whose profile time zone is far from India.
insert into auth.users (id, email, aud, role, instance_id) values
  ('27000000-0000-0000-0000-000000000001', 'sac-sys@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('27000000-0000-0000-0000-000000000002', 'sac-lead@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('27000000-0000-0000-0000-000000000003', 'sac-far@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
update public.profiles set global_role = 'system_admin' where id = '27000000-0000-0000-0000-000000000001';
update public.profiles set timezone = 'Pacific/Honolulu' where id = '27000000-0000-0000-0000-000000000003';

insert into public.projects (id, key, name, client_code) values
  ('27e00000-0000-0000-0000-00000000000a', 'SACA', 'Standups and invites', 'C-2701');
insert into public.project_members (project_id, user_id, project_role) values
  ('27e00000-0000-0000-0000-00000000000a', '27000000-0000-0000-0000-000000000002', 'admin'),
  ('27e00000-0000-0000-0000-00000000000a', '27000000-0000-0000-0000-000000000003', 'member');

-- ===========================================================================
-- 0026: one business date.
-- ===========================================================================
select is(
  private.company_today(), (now() at time zone 'Asia/Kolkata')::date,
  'the business date is today in India'
);
select is(
  private.user_today('27000000-0000-0000-0000-000000000003'), private.company_today(),
  'everyone''s "today" is the business date, whatever their profile time zone'
);

-- ===========================================================================
-- 0027: standups.
-- ===========================================================================
do $$ begin perform test_helpers.login('27000000-0000-0000-0000-000000000002'); end $$;
select lives_ok(
  $$insert into public.standup_sessions (id, project_id, date, created_by)
      values ('27c00000-0000-0000-0000-000000000001', '27e00000-0000-0000-0000-00000000000a', current_date - 3,
              '27000000-0000-0000-0000-000000000002')$$,
  'a Lead starts a standup'
);
select throws_ok(
  $$insert into public.standup_sessions (project_id, date, created_by)
      values ('27e00000-0000-0000-0000-00000000000a', current_date, '27000000-0000-0000-0000-000000000002')$$,
  '23505', null, 'a second standup for the same project cannot start while one is in progress'
);
reset role;
select is(
  (select date from public.standup_sessions where id = '27c00000-0000-0000-0000-000000000001'),
  private.company_today(), 'a new standup takes the business date from the database, not the client'
);

-- Simulate a session started 3 hours ago and never ended (the session trigger keeps started_at,
-- so it is switched off for this fixture update only).
alter table public.standup_sessions disable trigger standup_sessions_before_write;
update public.standup_sessions set started_at = now() - interval '3 hours'
 where id = '27c00000-0000-0000-0000-000000000001';
alter table public.standup_sessions enable trigger standup_sessions_before_write;

do $$ begin perform test_helpers.login('27000000-0000-0000-0000-000000000003'); end $$;
select ok(public.close_stale_standups() >= 1, 'any signed-in user can trigger closing stale standups');
reset role;
select is(
  (select ended_at = started_at + interval '2 hours' from public.standup_sessions where id = '27c00000-0000-0000-0000-000000000001'),
  true, 'a stale standup is closed 2 hours after it started'
);
select ok(
  (select summary like 'Closed automatically%' from public.standup_sessions where id = '27c00000-0000-0000-0000-000000000001'),
  'the summary says it was closed automatically'
);

do $$ begin perform test_helpers.login('27000000-0000-0000-0000-000000000002'); end $$;
select lives_ok(
  $$insert into public.standup_sessions (id, project_id, date, created_by)
      values ('27c00000-0000-0000-0000-000000000002', '27e00000-0000-0000-0000-00000000000a', current_date,
              '27000000-0000-0000-0000-000000000002')$$,
  'once the old one is closed, a new standup can start'
);
reset role;

-- A session still open at insert time is closed first by the statement trigger.
alter table public.standup_sessions disable trigger standup_sessions_before_write;
update public.standup_sessions set started_at = now() - interval '5 hours'
 where id = '27c00000-0000-0000-0000-000000000002';
alter table public.standup_sessions enable trigger standup_sessions_before_write;
do $$ begin perform test_helpers.login('27000000-0000-0000-0000-000000000002'); end $$;
select lives_ok(
  $$insert into public.standup_sessions (project_id, date, created_by)
      values ('27e00000-0000-0000-0000-00000000000a', current_date, '27000000-0000-0000-0000-000000000002')$$,
  'starting a standup first closes a stale one for the same project'
);
reset role;

-- ===========================================================================
-- 0027: invitations are for system admins only.
-- ===========================================================================
do $$ begin perform test_helpers.login('27000000-0000-0000-0000-000000000002'); end $$;
select throws_ok(
  $$select public.create_invitation('sac-new@standuphub.test', 'New Person', 'user',
      '[{"project_id": "27e00000-0000-0000-0000-00000000000a", "project_role": "member"}]'::jsonb)$$,
  '42501', 'Only system administrators can invite people.', 'a Lead can no longer invite people'
);
reset role;

do $$ begin perform test_helpers.login('27000000-0000-0000-0000-000000000001'); end $$;
select isnt(
  public.create_invitation('sac-new@standuphub.test', 'New Person', 'user',
    '[{"project_id": "27e00000-0000-0000-0000-00000000000a", "project_role": "member"}]'::jsonb),
  null::uuid, 'a system admin can invite people'
);
reset role;

select lives_ok(
  $$insert into public.invitations (email, invited_by) values ('sac-seed@standuphub.test', null)$$,
  'the service role / seed is not restricted'
);

select * from finish();
rollback;
