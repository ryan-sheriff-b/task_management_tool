-- pgTAP: migration 0011 – teams are removed; people are organised by project only.
-- "Lead" = project admin of a project the person belongs to; "teammate" = shares a project.
-- Requirements: FR-TEAM-01/02/03, NFR-02.
begin;
select plan(16);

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

-- sys: system admin · pm: admin of RT1 · dev, mate: members of RT1 · stranger: member of RT2 only.
insert into auth.users (id, email, aud, role, instance_id) values
  ('42000000-0000-0000-0000-000000000001', 'rt-sys@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('42000000-0000-0000-0000-000000000002', 'rt-pm@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('42000000-0000-0000-0000-000000000003', 'rt-dev@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('42000000-0000-0000-0000-000000000004', 'rt-mate@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('42000000-0000-0000-0000-000000000005', 'rt-stranger@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

update public.profiles set global_role = 'system_admin' where id = '42000000-0000-0000-0000-000000000001';

insert into public.projects (id, key, name, client_code) values
  ('e5000000-0000-0000-0000-000000000001', 'RTONE', 'Remove teams one', 'C-501'),
  ('e5000000-0000-0000-0000-000000000002', 'RTTWO', 'Remove teams two', 'C-502');

insert into public.project_members (project_id, user_id, project_role) values
  ('e5000000-0000-0000-0000-000000000001', '42000000-0000-0000-0000-000000000002', 'admin'),
  ('e5000000-0000-0000-0000-000000000001', '42000000-0000-0000-0000-000000000003', 'member'),
  ('e5000000-0000-0000-0000-000000000001', '42000000-0000-0000-0000-000000000004', 'member'),
  ('e5000000-0000-0000-0000-000000000002', '42000000-0000-0000-0000-000000000005', 'member');

-- ---------------------------------------------------------------------------
-- Schema: team tables, columns and helpers are gone; standup settings live on projects
-- ---------------------------------------------------------------------------
select ok(to_regclass('public.teams') is null, 'the teams table no longer exists');
select ok(to_regclass('public.team_leads') is null, 'the team_leads table no longer exists');
select ok(to_regclass('public.team_members') is null, 'the team_members table no longer exists');

select ok(
  not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'invitations' and column_name in ('team_id', 'lead_id')
  ),
  'invitations have no team or lead columns'
);

select ok(
  not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'standup_sessions'
      and column_name in ('team_id', 'team_ids', 'lead_id')
  )
  and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'standup_sessions' and column_name = 'project_id'
  ),
  'standup sessions belong to a project (or to everyone), not a team'
);

select ok(
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'projects'
      and column_name in ('standup_time', 'timebox_min', 'timezone')) = 3,
  'projects carry the standup time, timebox and time zone'
);

select ok(
  to_regprocedure('private.is_lead_of_team(uuid)') is null
  and to_regprocedure('private.is_team_member(uuid)') is null,
  'the team-only helper functions are dropped'
);

select ok(
  to_regprocedure('public.create_invitation(text, text, public.global_role, jsonb, uuid, uuid)') is null
  and to_regprocedure('public.create_invitation(text, text, public.global_role, jsonb)') is not null,
  'create_invitation no longer takes a team or lead'
);

-- ---------------------------------------------------------------------------
-- Invitations without a project
-- ---------------------------------------------------------------------------
do $$ begin perform test_helpers.login('42000000-0000-0000-0000-000000000001'); end $$;  -- sys

select isnt(
  public.create_invitation('rt-no-project@standuphub.test', 'Robin Noproject', 'user', '[]'::jsonb),
  null::uuid,
  'a system admin can invite someone with no project'
);

reset role;
do $$ begin perform test_helpers.login('42000000-0000-0000-0000-000000000002'); end $$;  -- pm

select throws_ok(
  $$select public.create_invitation('rt-pm-no-project@standuphub.test', null, 'user', '[]'::jsonb)$$,
  '22023',
  'Choose at least one project.',
  'a project admin cannot invite someone with no project'
);

-- ---------------------------------------------------------------------------
-- Lead and teammate are project roles
-- ---------------------------------------------------------------------------
select ok(
  private.is_team_lead_of('42000000-0000-0000-0000-000000000003'),
  'the admin of a project is the lead of its members'
);
select ok(
  not private.is_team_lead_of('42000000-0000-0000-0000-000000000005'),
  'a project admin is not the lead of people in other projects'
);
select ok(
  private.is_teammate('42000000-0000-0000-0000-000000000003'),
  'a project admin and the project''s members are teammates'
);

reset role;
do $$ begin perform test_helpers.login('42000000-0000-0000-0000-000000000003'); end $$;  -- dev

select ok(
  not private.is_team_lead_of('42000000-0000-0000-0000-000000000004'),
  'a plain member is nobody''s lead'
);
select ok(
  private.is_teammate('42000000-0000-0000-0000-000000000004'),
  'members of the same project are teammates'
);
select ok(
  not private.is_teammate('42000000-0000-0000-0000-000000000005'),
  'people with no project in common are not teammates'
);

select * from finish();
rollback;
