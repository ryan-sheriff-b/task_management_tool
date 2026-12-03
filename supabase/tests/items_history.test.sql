-- pgTAP tests for Blocks 3/4/6: work item RLS and guards, history triggers, blockers,
-- daily updates, standup sessions and the availability_inputs RPC. Run with `supabase test db`.

begin;
select plan(32);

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

-- ---------------------------------------------------------------------------
-- Fixtures: pm (admin of P1), lead (member of P1 and admin of P3, where dev and mate are members,
-- so lead "leads" them – migration 0011), dev (assignee), mate (teammate, P1 member),
-- outsider (admin of P2 only).
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, aud, role, instance_id) values
  ('20000000-0000-0000-0000-000000000002', 'pm2@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('20000000-0000-0000-0000-000000000003', 'lead3@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('20000000-0000-0000-0000-000000000005', 'dev5@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('20000000-0000-0000-0000-000000000006', 'mate6@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('20000000-0000-0000-0000-000000000007', 'outsider7@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

insert into public.projects (id, key, name, client_code) values
  ('e0000000-0000-0000-0000-000000000001', 'PITM', 'Items project', 'C-101'),
  ('e0000000-0000-0000-0000-000000000002', 'PHID', 'Hidden project', 'C-102'),
  ('e0000000-0000-0000-0000-000000000003', 'PLED', 'Lead project', 'C-103');

insert into public.project_members (project_id, user_id, project_role) values
  ('e0000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'admin'),
  ('e0000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', 'member'),
  ('e0000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000005', 'member'),
  ('e0000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000006', 'member'),
  ('e0000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000005', 'member'),
  ('e0000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000007', 'admin'),
  ('e0000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000003', 'admin'),
  ('e0000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000005', 'member'),
  ('e0000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000006', 'member');

-- An item on the hidden project, assigned to dev (pm and mate cannot see P2).
insert into public.work_items (id, project_id, title, assignee_id, stage, remaining_h)
values ('a1000000-0000-0000-0000-000000000099', 'e0000000-0000-0000-0000-000000000002',
        'Secret task', '20000000-0000-0000-0000-000000000005', 4, 6);

-- ---------------------------------------------------------------------------
-- Create (FR-ITEM-01) and key generation
-- ---------------------------------------------------------------------------
do $$ begin perform test_helpers.login('20000000-0000-0000-0000-000000000005'); end $$;  -- dev

select throws_ok(
  $$insert into public.work_items (project_id, title) values ('e0000000-0000-0000-0000-000000000001', 'By dev')$$,
  '42501', null, 'a plain member cannot create an item'
);

reset role;
do $$ begin perform test_helpers.login('20000000-0000-0000-0000-000000000002'); end $$;  -- pm

select lives_ok(
  $$insert into public.work_items (id, project_id, title, assignee_id, stage, estimate_h)
    values ('a1000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001',
            'Login page', '20000000-0000-0000-0000-000000000005', 2, 8)$$,
  'a project admin can create an item'
);

select is(
  (select key from public.work_items where id = 'a1000000-0000-0000-0000-000000000001'),
  'PITM-1', 'the item key is PROJECT-sequence'
);

select throws_ok(
  $$insert into public.work_items (project_id, title, assignee_id)
    values ('e0000000-0000-0000-0000-000000000001', 'Bad', '20000000-0000-0000-0000-000000000007')$$,
  '23514', 'the assignee must be a member of the project', 'an item cannot be assigned to a non-member'
);

select is(
  (select count(*)::int from public.item_events
    where work_item_id = 'a1000000-0000-0000-0000-000000000001' and event_type = 'created'
      and actor_id = '20000000-0000-0000-0000-000000000002'),
  1, 'creating an item writes a created event with the actor'
);

select is(
  (select count(*)::int from public.work_items where project_id = 'e0000000-0000-0000-0000-000000000002'),
  0, 'a PM cannot see items of a project they are not in'
);

-- ---------------------------------------------------------------------------
-- Assignee updates (FR-ITEM-02) and history (FR-ITEM-03, FR-HIST-04)
-- ---------------------------------------------------------------------------
reset role;
do $$ begin perform test_helpers.login('20000000-0000-0000-0000-000000000005'); end $$;  -- dev

update public.work_items set stage = 4, remaining_h = 5 where id = 'a1000000-0000-0000-0000-000000000001';

select is(
  (select stage::int from public.work_items where id = 'a1000000-0000-0000-0000-000000000001'),
  4, 'the assignee can change the stage'
);

select is(
  (select before ->> 'stage' || '>' || (after ->> 'stage') from public.item_events
    where work_item_id = 'a1000000-0000-0000-0000-000000000001' and event_type = 'stage_changed'
      and actor_id = '20000000-0000-0000-0000-000000000005'),
  '2>4', 'a stage change is recorded with before, after and actor'
);

select is(
  (select count(*)::int from public.item_events
    where work_item_id = 'a1000000-0000-0000-0000-000000000001' and event_type = 'remaining_changed'),
  0, 'remaining hours follow the estimate (0019), so no separate remaining_changed row is written (0025)'
);

select throws_ok(
  $$update public.work_items set assignee_id = '20000000-0000-0000-0000-000000000006'
    where id = 'a1000000-0000-0000-0000-000000000001'$$,
  '42501', 'only a lead or project admin can reassign or rename an item',
  'an assignee cannot reassign their own item'
);

update public.work_items set is_blocked = true, key = 'HACK-1' where id = 'a1000000-0000-0000-0000-000000000001';
select is(
  (select key || ':' || is_blocked::text from public.work_items where id = 'a1000000-0000-0000-0000-000000000001'),
  'PITM-1:false', 'key and is_blocked cannot be set directly'
);

select throws_ok(
  $$delete from public.work_items where id = 'a1000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'nobody can delete an item'
);

select is(
  (select count(*)::int from public.work_items where project_id = 'e0000000-0000-0000-0000-000000000002'),
  1, 'the assignee sees their item on the other project'
);

-- ---------------------------------------------------------------------------
-- Teammate is read-only (acceptance: edits refused)
-- ---------------------------------------------------------------------------
reset role;
do $$ begin perform test_helpers.login('20000000-0000-0000-0000-000000000006'); end $$;  -- mate

update public.work_items set stage = 7 where id = 'a1000000-0000-0000-0000-000000000001';
reset role;
select is(
  (select stage::int from public.work_items where id = 'a1000000-0000-0000-0000-000000000001'),
  4, 'a teammate''s update of someone else''s item affects no rows'
);

-- ---------------------------------------------------------------------------
-- Lead (admin of another project the assignee is in) can reassign
-- ---------------------------------------------------------------------------
do $$ begin perform test_helpers.login('20000000-0000-0000-0000-000000000003'); end $$;  -- lead

select lives_ok(
  $$update public.work_items set assignee_id = '20000000-0000-0000-0000-000000000006', title = 'Login page v2'
    where id = 'a1000000-0000-0000-0000-000000000001'$$,
  'a lead can reassign and rename an item of a member they lead'
);

select is(
  (select count(*)::int from public.item_events
    where work_item_id = 'a1000000-0000-0000-0000-000000000001'
      and event_type in ('assignee_changed', 'title_changed')),
  2, 'reassign and rename each write an event'
);

-- ---------------------------------------------------------------------------
-- item_events are append-only; only comments may be inserted directly
-- ---------------------------------------------------------------------------
select throws_ok(
  $$update public.item_events set comment = 'x' where work_item_id = 'a1000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'events cannot be updated'
);

select throws_ok(
  $$delete from public.item_events where work_item_id = 'a1000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'events cannot be deleted'
);

select throws_ok(
  $$insert into public.item_events (work_item_id, event_type, actor_id, after)
    values ('a1000000-0000-0000-0000-000000000001', 'stage_changed', '20000000-0000-0000-0000-000000000003', '{"stage":8}')$$,
  '42501', null, 'a forged stage event is refused'
);

select lives_ok(
  $$insert into public.item_events (work_item_id, event_type, actor_id, comment)
    values ('a1000000-0000-0000-0000-000000000001', 'comment', '20000000-0000-0000-0000-000000000003', 'Looks good')$$,
  'an editor can add a timeline comment'
);

-- ---------------------------------------------------------------------------
-- Blockers (FR-BLK-01/02)
-- ---------------------------------------------------------------------------
reset role;
do $$ begin perform test_helpers.login('20000000-0000-0000-0000-000000000006'); end $$;  -- mate (now assignee)

select lives_ok(
  $$insert into public.blockers (id, work_item_id, raised_by, description, category)
    values ('b1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001',
            '20000000-0000-0000-0000-000000000006', 'Waiting for API keys', 'access')$$,
  'anyone who can see the item can raise a blocker'
);

select is(
  (select is_blocked from public.work_items where id = 'a1000000-0000-0000-0000-000000000001'),
  true, 'raising a blocker sets is_blocked'
);

reset role;
do $$ begin perform test_helpers.login('20000000-0000-0000-0000-000000000003'); end $$;  -- lead

update public.blockers set resolved_at = now(), note = 'Keys shared' where id = 'b1000000-0000-0000-0000-000000000001';

select is(
  (select is_blocked from public.work_items where id = 'a1000000-0000-0000-0000-000000000001'),
  false, 'resolving the last open blocker clears is_blocked'
);

select is(
  (select string_agg(event_type::text, ',' order by id) from public.item_events
    where work_item_id = 'a1000000-0000-0000-0000-000000000001' and event_type::text like 'blocker%'),
  'blocker_raised,blocker_resolved', 'blocker raise and resolve appear on the timeline'
);

select throws_ok(
  $$update public.blockers set resolved_at = null where id = 'b1000000-0000-0000-0000-000000000001'$$,
  '42501', 'a resolved blocker cannot be reopened; raise a new one', 'a resolved blocker cannot be reopened'
);

-- ---------------------------------------------------------------------------
-- Daily updates (FR-UPD-01/03)
-- ---------------------------------------------------------------------------
reset role;
do $$ begin perform test_helpers.login('20000000-0000-0000-0000-000000000005'); end $$;  -- dev

select lives_ok(
  $$insert into public.daily_updates (user_id, date, yesterday, today_item_ids, status)
    values ('20000000-0000-0000-0000-000000000005', private.user_today('20000000-0000-0000-0000-000000000005'),
            'Did things', array['a1000000-0000-0000-0000-000000000099'::uuid, 'a1000000-0000-0000-0000-000000000001'::uuid],
            'on_track')$$,
  'a user can post today''s update'
);

select is(
  (select today_item_ids from public.daily_updates where user_id = '20000000-0000-0000-0000-000000000005'),
  array['a1000000-0000-0000-0000-000000000099'::uuid],
  'items the user is not assigned to are dropped from today''s picks'
);

select throws_ok(
  $$insert into public.daily_updates (user_id, date) values ('20000000-0000-0000-0000-000000000005', '2020-01-01')$$,
  '42501', null, 'a user cannot back-date an update'
);

reset role;
select is(
  (select count(*)::int from public.item_events
    where work_item_id = 'a1000000-0000-0000-0000-000000000099' and event_type = 'picked_today'),
  1, 'picking an item for today writes a picked_today event'
);

-- ---------------------------------------------------------------------------
-- Standup sessions (FR-STD-01)
-- ---------------------------------------------------------------------------
do $$ begin perform test_helpers.login('20000000-0000-0000-0000-000000000005'); end $$;  -- dev

select throws_ok(
  $$insert into public.standup_sessions (project_id, date, created_by)
    values ('e0000000-0000-0000-0000-000000000001', current_date, '20000000-0000-0000-0000-000000000005')$$,
  '42501', null, 'a member cannot start a standup'
);

reset role;
do $$ begin perform test_helpers.login('20000000-0000-0000-0000-000000000002'); end $$;  -- pm

select lives_ok(
  $$insert into public.standup_sessions (project_id, date, created_by)
    values ('e0000000-0000-0000-0000-000000000001', current_date, '20000000-0000-0000-0000-000000000002')$$,
  'a project admin can start a standup for their project'
);

reset role;
do $$ begin perform test_helpers.login('20000000-0000-0000-0000-000000000003'); end $$;  -- lead

-- ---------------------------------------------------------------------------
-- availability_inputs: totals across projects, masked where the viewer is not a member (NFR-08)
-- ---------------------------------------------------------------------------
select is(
  -- Client codes are generated (migration 0033), so look up the hidden project's code.
  (select jsonb_path_query_array(data, '$.items[*] ? (@.label == $code).id',
     jsonb_build_object('code', (select client_code from public.projects where id = 'e0000000-0000-0000-0000-000000000002')))
   from public.availability_inputs(
     array['20000000-0000-0000-0000-000000000005'::uuid], current_date, current_date + 6)),
  '[null]'::jsonb,
  'a lead sees the hidden-project item as a masked number (no id, client code label)'
);

select * from finish();
rollback;
