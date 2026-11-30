-- pgTAP tests for the Block 2 RLS policies, guards and audit trail. Run with `supabase test db`.
-- Self-contained: fixtures are created inside the transaction and rolled back at the end.

begin;
select plan(52);

-- ---------------------------------------------------------------------------
-- Persona switching (same pattern as rls_core: request.jwt.claims + role authenticated)
-- ---------------------------------------------------------------------------
create function pg_temp.become(p_uid uuid)
returns void
language plpgsql
as $$
begin
  execute 'reset role';
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
end
$$;

create function pg_temp.become_postgres()
returns void
language plpgsql
as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end
$$;

-- ---------------------------------------------------------------------------
-- Fixtures (run as postgres, which bypasses RLS)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, aud, role, instance_id) values
  ('a0000000-0000-0000-0000-000000000001', 'sa@standuphub.test',  'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('a0000000-0000-0000-0000-000000000002', 'pm@standuphub.test',  'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('a0000000-0000-0000-0000-000000000003', 'lead1@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('a0000000-0000-0000-0000-000000000004', 'lead2@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('a0000000-0000-0000-0000-000000000005', 'dev1@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('a0000000-0000-0000-0000-000000000006', 'dev2@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('a0000000-0000-0000-0000-000000000007', 'dev3@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('a0000000-0000-0000-0000-000000000008', 'dev4@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

update public.profiles set global_role = 'system_admin' where id = 'a0000000-0000-0000-0000-000000000001';

-- Projects: PAY (PM admin; lead1, dev1, dev2 members), RTL (dev3 member only).
insert into public.projects (id, key, name, client_code) values
  ('b0000000-0000-0000-0000-000000000001', 'PAY', 'Payments', 'CLI-A'),
  ('b0000000-0000-0000-0000-000000000002', 'RTL', 'Retail', 'CLI-B');

insert into public.project_members (project_id, user_id, project_role) values
  ('b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000002', 'admin'),
  ('b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000003', 'member'),
  ('b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000005', 'member'),
  ('b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000006', 'member'),
  ('b0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000007', 'member');

-- Teams: Alpha (lead1; dev1 and dev2 under lead1, lead1 itself). Beta (lead2; dev3 under lead2).
insert into public.teams (id, name) values
  ('c0000000-0000-0000-0000-000000000001', 'Alpha'),
  ('c0000000-0000-0000-0000-000000000002', 'Beta');

insert into public.team_leads (team_id, user_id) values
  ('c0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000003'),
  ('c0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000004');

insert into public.team_members (team_id, user_id, lead_id) values
  ('c0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000003', null),
  ('c0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000005', 'a0000000-0000-0000-0000-000000000003'),
  ('c0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000006', 'a0000000-0000-0000-0000-000000000003'),
  ('c0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000004', null),
  ('c0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000007', 'a0000000-0000-0000-0000-000000000004');

insert into public.allocations (user_id, project_id, percent, from_date) values
  ('a0000000-0000-0000-0000-000000000005', 'b0000000-0000-0000-0000-000000000001', 60, '2026-11-30'),
  ('a0000000-0000-0000-0000-000000000006', 'b0000000-0000-0000-0000-000000000001', 100, '2026-11-30'),
  ('a0000000-0000-0000-0000-000000000007', 'b0000000-0000-0000-0000-000000000002', 80, '2026-11-30');

insert into public.leave (user_id, date, portion) values
  ('a0000000-0000-0000-0000-000000000005', '2026-11-25', 1),
  ('a0000000-0000-0000-0000-000000000007', '2026-11-25', 1);

-- Work items: I1 (PAY, dev1), I2 (PAY, dev2), I3 (RTL, dev3).
insert into public.work_items (id, key, project_id, title, assignee_id, stage, remaining_h) values
  ('d0000000-0000-0000-0000-000000000001', 'PAY-1', 'b0000000-0000-0000-0000-000000000001', 'Build ledger', 'a0000000-0000-0000-0000-000000000005', 4, 6),
  ('d0000000-0000-0000-0000-000000000002', 'PAY-2', 'b0000000-0000-0000-0000-000000000001', 'Write spec', 'a0000000-0000-0000-0000-000000000006', 2, 3),
  ('d0000000-0000-0000-0000-000000000003', 'RTL-1', 'b0000000-0000-0000-0000-000000000002', 'Catalogue', 'a0000000-0000-0000-0000-000000000007', 3, 5);

insert into public.item_events (work_item_id, event_type, actor_id) values
  ('d0000000-0000-0000-0000-000000000001', 'created', 'a0000000-0000-0000-0000-000000000002');

-- ---------------------------------------------------------------------------
-- Visibility: developers see their own and shared-project data only
-- ---------------------------------------------------------------------------
select pg_temp.become('a0000000-0000-0000-0000-000000000005');

select is(
  (select count(*)::int from public.allocations),
  2,
  'dev1 sees own and PAY teammate allocations, not the RTL allocation'
);

select is(
  (select count(*)::int from public.work_items),
  2,
  'dev1 sees the two PAY work items and none of the RTL work item'
);

select is(
  (select count(*)::int from public.leave where user_id = 'a0000000-0000-0000-0000-000000000005'),
  1,
  'dev1 sees their own leave'
);

select pg_temp.become('a0000000-0000-0000-0000-000000000006');

select is(
  (select count(*)::int from public.leave where user_id = 'a0000000-0000-0000-0000-000000000005'),
  1,
  'teammate dev2 sees the leave of dev1'
);

select is(
  (select count(*)::int from public.leave where user_id = 'a0000000-0000-0000-0000-000000000007'),
  0,
  'teammate cannot see leave of someone outside their teams and projects'
);

-- ---------------------------------------------------------------------------
-- allocations
-- ---------------------------------------------------------------------------
select pg_temp.become('a0000000-0000-0000-0000-000000000005');

select throws_ok(
  $$insert into public.allocations (user_id, project_id, percent, from_date)
    values ('a0000000-0000-0000-0000-000000000005', 'b0000000-0000-0000-0000-000000000001', 10, '2026-11-30')$$,
  '42501',
  'new row violates row-level security policy for table "allocations"',
  'developer cannot insert an allocation'
);

select pg_temp.become('a0000000-0000-0000-0000-000000000002');

select lives_ok(
  $$insert into public.allocations (user_id, project_id, percent, from_date)
    values ('a0000000-0000-0000-0000-000000000006', 'b0000000-0000-0000-0000-000000000001', 20, '2026-11-30')$$,
  'PM of the project can insert an allocation'
);

select pg_temp.become('a0000000-0000-0000-0000-000000000003');

select lives_ok(
  $$insert into public.allocations (user_id, project_id, percent, from_date)
    values ('a0000000-0000-0000-0000-000000000005', 'b0000000-0000-0000-0000-000000000001', 10, '2026-11-30')$$,
  'team lead can insert an allocation for own team member on a shared project'
);

select throws_ok(
  $$insert into public.allocations (user_id, project_id, percent, from_date)
    values ('a0000000-0000-0000-0000-000000000007', 'b0000000-0000-0000-0000-000000000001', 10, '2026-11-30')$$,
  '42501',
  'new row violates row-level security policy for table "allocations"',
  'team lead cannot insert an allocation for a person outside their team'
);

select throws_ok(
  $$insert into public.allocations (user_id, project_id, percent, from_date)
    values ('a0000000-0000-0000-0000-000000000005', 'b0000000-0000-0000-0000-000000000002', 10, '2026-11-30')$$,
  '42501',
  'new row violates row-level security policy for table "allocations"',
  'team lead who is not on the project cannot insert an allocation for it'
);

-- ---------------------------------------------------------------------------
-- leave
-- ---------------------------------------------------------------------------
select lives_ok(
  $$insert into public.leave (user_id, date, portion)
    values ('a0000000-0000-0000-0000-000000000005', '2026-11-30', 1)$$,
  'team lead can insert leave for own team member'
);

select throws_ok(
  $$insert into public.leave (user_id, date, portion)
    values ('a0000000-0000-0000-0000-000000000007', '2026-11-30', 1)$$,
  '42501',
  'new row violates row-level security policy for table "leave"',
  'team lead cannot insert leave for a person outside their team'
);

select pg_temp.become('a0000000-0000-0000-0000-000000000005');

select throws_ok(
  $$insert into public.leave (user_id, date, portion)
    values ('a0000000-0000-0000-0000-000000000005', '2026-12-01', 1)$$,
  '42501',
  'new row violates row-level security policy for table "leave"',
  'developer cannot enter their own leave'
);

-- ---------------------------------------------------------------------------
-- non_project_time
-- ---------------------------------------------------------------------------
select pg_temp.become('a0000000-0000-0000-0000-000000000007');

select lives_ok(
  $$insert into public.non_project_time (user_id, weekday, category, hours)
    values ('a0000000-0000-0000-0000-000000000007', 5, 'training', 2)$$,
  'developer can log their own weekly non-project time'
);

select throws_ok(
  $$insert into public.non_project_time (user_id, weekday, category, hours)
    values ('a0000000-0000-0000-0000-000000000005', 5, 'training', 2)$$,
  '42501',
  'new row violates row-level security policy for table "non_project_time"',
  'developer cannot log non-project time for another person'
);

-- ---------------------------------------------------------------------------
-- work_items
-- ---------------------------------------------------------------------------
select pg_temp.become('a0000000-0000-0000-0000-000000000005');

select throws_ok(
  $$insert into public.work_items (key, project_id, title) values ('PAY-99', 'b0000000-0000-0000-0000-000000000001', 'Sneaky')$$,
  '42501',
  'new row violates row-level security policy for table "work_items"',
  'developer cannot insert a work item'
);

select lives_ok(
  $$update public.work_items set stage = 5, remaining_h = 3 where id = 'd0000000-0000-0000-0000-000000000001'$$,
  'assignee can update stage and remaining hours'
);

select is(
  (select stage::int from public.work_items where id = 'd0000000-0000-0000-0000-000000000001'),
  5,
  'the assignee stage change is stored'
);

select throws_ok(
  $$update public.work_items set assignee_id = 'a0000000-0000-0000-0000-000000000006' where id = 'd0000000-0000-0000-0000-000000000001'$$,
  '42501',
  'only a team lead or project administrator can reassign or re-key a work item',
  'assignee cannot change assignee_id'
);

select throws_ok(
  $$update public.work_items set is_blocked = true where id = 'd0000000-0000-0000-0000-000000000001'$$,
  '42501',
  'the blocked flag is managed by blockers',
  'assignee cannot set is_blocked directly'
);

select pg_temp.become('a0000000-0000-0000-0000-000000000006');

with u as (update public.work_items set remaining_h = 1 where id = 'd0000000-0000-0000-0000-000000000001' returning 1)
select is(
  (select count(*)::int from u),
  0,
  'a teammate who is not the assignee or a lead updates 0 rows'
);

select pg_temp.become('a0000000-0000-0000-0000-000000000003');

select lives_ok(
  $$update public.work_items set assignee_id = 'a0000000-0000-0000-0000-000000000006' where id = 'd0000000-0000-0000-0000-000000000001'$$,
  'team lead can reassign a work item of their team member'
);

select pg_temp.become('a0000000-0000-0000-0000-000000000002');

with u as (delete from public.work_items where id = 'd0000000-0000-0000-0000-000000000001' returning 1)
select is(
  (select count(*)::int from u),
  0,
  'project PM cannot delete a work item (no delete policy)'
);

select pg_temp.become('a0000000-0000-0000-0000-000000000001');

with u as (delete from public.work_items where id = 'd0000000-0000-0000-0000-000000000001' returning 1)
select is(
  (select count(*)::int from u),
  0,
  'system admin cannot delete a work item either'
);

select throws_ok(
  $$update public.work_items set project_id = 'b0000000-0000-0000-0000-000000000002' where id = 'd0000000-0000-0000-0000-000000000001'$$,
  '42501',
  'work item project cannot be changed',
  'nobody can move a work item to another project, even a system admin'
);

-- ---------------------------------------------------------------------------
-- item_events: append-only, comments only from editors
-- ---------------------------------------------------------------------------
select pg_temp.become('a0000000-0000-0000-0000-000000000005');

select throws_ok(
  $$update public.item_events set comment = 'changed'$$,
  '42501',
  'permission denied for table item_events',
  'authenticated user cannot update item events'
);

select throws_ok(
  $$delete from public.item_events$$,
  '42501',
  'permission denied for table item_events',
  'authenticated user cannot delete item events'
);

select pg_temp.become('a0000000-0000-0000-0000-000000000006');

select lives_ok(
  $$insert into public.item_events (work_item_id, event_type, actor_id, comment)
    values ('d0000000-0000-0000-0000-000000000002', 'comment', 'a0000000-0000-0000-0000-000000000006', 'Spec is drafted')$$,
  'assignee can add a comment to their own item'
);

select throws_ok(
  $$insert into public.item_events (work_item_id, event_type, actor_id)
    values ('d0000000-0000-0000-0000-000000000002', 'stage_changed', 'a0000000-0000-0000-0000-000000000006')$$,
  '42501',
  'new row violates row-level security policy for table "item_events"',
  'developer cannot insert a stage_changed event'
);

select pg_temp.become('a0000000-0000-0000-0000-000000000007');

select is(
  (select count(*)::int from public.item_events),
  0,
  'a member of another project cannot see PAY item events'
);

-- ---------------------------------------------------------------------------
-- blockers
-- ---------------------------------------------------------------------------
select pg_temp.become('a0000000-0000-0000-0000-000000000006');

select lives_ok(
  $$insert into public.blockers (work_item_id, raised_by, description)
    values ('d0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000006', 'Waiting on client')$$,
  'project member can raise a blocker on a visible item'
);

select throws_ok(
  $$insert into public.blockers (work_item_id, raised_by, description)
    values ('d0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000007', 'Not mine')$$,
  '42501',
  'new row violates row-level security policy for table "blockers"',
  'a blocker cannot be raised in someone else''s name'
);

select pg_temp.become('a0000000-0000-0000-0000-000000000007');

select throws_ok(
  $$insert into public.blockers (work_item_id, raised_by, description)
    values ('d0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000007', 'Cannot see this item')$$,
  '42501',
  'new row violates row-level security policy for table "blockers"',
  'a blocker cannot be raised on an item the caller cannot see'
);

-- ---------------------------------------------------------------------------
-- standup_sessions
-- ---------------------------------------------------------------------------
select pg_temp.become('a0000000-0000-0000-0000-000000000005');

select throws_ok(
  $$insert into public.standup_sessions (team_id, date) values ('c0000000-0000-0000-0000-000000000001', '2026-11-30')$$,
  '42501',
  'new row violates row-level security policy for table "standup_sessions"',
  'developer cannot start a standup session'
);

select pg_temp.become('a0000000-0000-0000-0000-000000000003');

select lives_ok(
  $$insert into public.standup_sessions (team_id, date) values ('c0000000-0000-0000-0000-000000000001', '2026-11-30')$$,
  'team lead can start a standup session for their team'
);

-- ---------------------------------------------------------------------------
-- holidays
-- ---------------------------------------------------------------------------
select pg_temp.become('a0000000-0000-0000-0000-000000000005');

select throws_ok(
  $$insert into public.holidays (location, date, name) values ('IN', '2026-12-25', 'Christmas')$$,
  '42501',
  'new row violates row-level security policy for table "holidays"',
  'developer cannot add a holiday'
);

-- ---------------------------------------------------------------------------
-- teams and team_leads
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::int from public.teams where id = 'c0000000-0000-0000-0000-000000000001'),
  1,
  'team member sees their team'
);

select pg_temp.become('a0000000-0000-0000-0000-000000000007');

select is(
  (select count(*)::int from public.teams where id = 'c0000000-0000-0000-0000-000000000001'),
  0,
  'a developer in another team does not see team Alpha'
);

with u as (update public.teams set name = 'Hacked' where id = 'c0000000-0000-0000-0000-000000000001' returning 1)
select is(
  (select count(*)::int from u),
  0,
  'a developer of another team cannot rename team Alpha'
);

select pg_temp.become('a0000000-0000-0000-0000-000000000003');

select throws_ok(
  $$insert into public.team_leads (team_id, user_id) values ('c0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000004')$$,
  '42501',
  'new row violates row-level security policy for table "team_leads"',
  'team lead cannot add another lead (only PM or system admin)'
);

select pg_temp.become('a0000000-0000-0000-0000-000000000002');

select lives_ok(
  $$insert into public.teams (name) values ('Gamma')$$,
  'project PM can create a team'
);

-- ---------------------------------------------------------------------------
-- team_members: lead_id must be a lead of the same team
-- ---------------------------------------------------------------------------
select throws_ok(
  $$insert into public.team_members (team_id, user_id, lead_id)
    values ('c0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000008', 'a0000000-0000-0000-0000-000000000004')$$,
  '23514',
  'lead_id must be a lead of the same team',
  'team member cannot be given a lead who leads a different team'
);

select lives_ok(
  $$insert into public.team_members (team_id, user_id, lead_id)
    values ('c0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000008', 'a0000000-0000-0000-0000-000000000003')$$,
  'team member can be given a lead of the same team'
);

select throws_ok(
  $$update public.team_members set lead_id = 'a0000000-0000-0000-0000-000000000004'
    where team_id = 'c0000000-0000-0000-0000-000000000001' and user_id = 'a0000000-0000-0000-0000-000000000008'$$,
  '23514',
  'lead_id must be a lead of the same team',
  'changing lead_id to a lead of another team is refused'
);

-- ---------------------------------------------------------------------------
-- profiles: hours and location need management rights; identity fields are fixed
-- ---------------------------------------------------------------------------
select pg_temp.become('a0000000-0000-0000-0000-000000000005');

select throws_ok(
  $$update public.profiles set hours_per_day = 4 where id = 'a0000000-0000-0000-0000-000000000005'$$,
  '42501',
  'only a team lead, project admin or system administrator can change hours or location',
  'developer cannot change their own hours_per_day'
);

select throws_ok(
  $$update public.profiles set email = 'dev1-new@standuphub.test' where id = 'a0000000-0000-0000-0000-000000000005'$$,
  '42501',
  'profile id and email cannot be changed',
  'nobody can change their email through the API'
);

select pg_temp.become('a0000000-0000-0000-0000-000000000004');

with u as (update public.profiles set hours_per_day = 4 where id = 'a0000000-0000-0000-0000-000000000005' returning 1)
select is(
  (select count(*)::int from u),
  0,
  'a lead of another team cannot change the hours of dev1'
);

select pg_temp.become('a0000000-0000-0000-0000-000000000003');

select lives_ok(
  $$update public.profiles set hours_per_day = 6 where id = 'a0000000-0000-0000-0000-000000000005'$$,
  'team lead can change the hours of their team member'
);

-- ---------------------------------------------------------------------------
-- Audit trail (NFR-06)
-- ---------------------------------------------------------------------------
select pg_temp.become_postgres();

select is(
  (select count(*)::int from public.audit_log
   where entity = 'allocations' and action = 'insert'
     and actor_id = 'a0000000-0000-0000-0000-000000000002'),
  1,
  'an allocation inserted by the PM writes one audit row with the PM as actor'
);

select is(
  (select hours_per_day::int from public.profiles where id = 'a0000000-0000-0000-0000-000000000005'),
  6,
  'the team lead hours change is stored'
);

select pg_temp.become('a0000000-0000-0000-0000-000000000005');

select is(
  (select count(*)::int from public.audit_log),
  0,
  'developer cannot read audit_log rows'
);

select pg_temp.become('a0000000-0000-0000-0000-000000000001');

select ok(
  (select count(*) from public.audit_log) > 0,
  'system admin can read audit_log rows'
);

-- ---------------------------------------------------------------------------
-- Cleanup
-- ---------------------------------------------------------------------------
select pg_temp.become_postgres();

select * from finish();
rollback;
