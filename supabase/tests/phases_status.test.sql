-- pgTAP tests for migration 0016: phases (stage 1–7, old stage 8 retired) and task status
-- (todo → in_progress → done). FR-ITEM-02, FR-SDLC-01..05, FR-HIST-04, FR-AVL-01, FR-UPD-03.
-- Run with `supabase test db`.

begin;
select plan(15);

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
-- Fixtures: pm (admin of the project), dev (assignee), mate (plain member, not the assignee).
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, aud, role, instance_id) values
  ('16000000-0000-0000-0000-000000000001', 'pm16@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('16000000-0000-0000-0000-000000000002', 'dev16@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('16000000-0000-0000-0000-000000000003', 'mate16@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

insert into public.projects (id, key, name, client_code) values
  ('16e00000-0000-0000-0000-000000000001', 'PPHS', 'Phases project', 'C-160');

insert into public.project_members (project_id, user_id, project_role) values
  ('16e00000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000001', 'admin'),
  ('16e00000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000002', 'member'),
  ('16e00000-0000-0000-0000-000000000001', '16000000-0000-0000-0000-000000000003', 'member');

-- ---------------------------------------------------------------------------
-- Phases: 1 Backlog … 7 UAT; the old stage 8 "Done" is gone.
-- ---------------------------------------------------------------------------
select throws_ok(
  $$insert into public.work_items (project_id, title, stage)
    values ('16e00000-0000-0000-0000-000000000001', 'Old done', 8)$$,
  '23514', null, 'phase 8 no longer exists (phases are 1–7)'
);

do $$ begin perform test_helpers.login('16000000-0000-0000-0000-000000000001'); end $$;  -- pm

insert into public.work_items (id, project_id, title, assignee_id, stage, estimate_h, remaining_h) values
  ('16a00000-0000-0000-0000-000000000001', '16e00000-0000-0000-0000-000000000001', 'Build API', '16000000-0000-0000-0000-000000000002', 4, 6, 5),
  ('16a00000-0000-0000-0000-000000000002', '16e00000-0000-0000-0000-000000000001', 'Write spec', '16000000-0000-0000-0000-000000000002', 3, 4, 3);

select is(
  (select status::text from public.work_items where id = '16a00000-0000-0000-0000-000000000001'),
  'todo', 'a new task starts as To do'
);

select ok(
  (select closed_at is null from public.work_items where id = '16a00000-0000-0000-0000-000000000001'),
  'an open task has no closed_at'
);

-- ---------------------------------------------------------------------------
-- Status changes by the assignee, with history (FR-HIST-04)
-- ---------------------------------------------------------------------------
reset role;
do $$ begin perform test_helpers.login('16000000-0000-0000-0000-000000000002'); end $$;  -- dev

select lives_ok(
  $$update public.work_items set status = 'in_progress' where id = '16a00000-0000-0000-0000-000000000001'$$,
  'the assignee can start a task'
);

reset role;
select is(
  (select (before ->> 'status') || '>' || (after ->> 'status') from public.item_events
    where work_item_id = '16a00000-0000-0000-0000-000000000001' and event_type = 'status_changed'),
  'todo>in_progress', 'starting a task writes a status_changed event'
);

do $$ begin perform test_helpers.login('16000000-0000-0000-0000-000000000002'); end $$;  -- dev

select lives_ok(
  $$update public.work_items set status = 'done' where id = '16a00000-0000-0000-0000-000000000001'$$,
  'the assignee can complete a task'
);

reset role;
select ok(
  (select closed_at is not null and remaining_h = 0 and stage = 4
     from public.work_items where id = '16a00000-0000-0000-0000-000000000001'),
  'done sets closed_at, clears remaining hours and keeps the task in its phase'
);

select is(
  (select count(*)::int from public.item_events
    where work_item_id = '16a00000-0000-0000-0000-000000000001' and event_type = 'closed'
      and before ->> 'status' = 'in_progress' and after ->> 'status' = 'done' and after ->> 'stage' = '4'),
  1, 'completing a task writes one closed event with the phase it was closed in'
);

-- ---------------------------------------------------------------------------
-- Done tasks leave planned load and today's picks (FR-AVL-01, FR-UPD-03)
-- ---------------------------------------------------------------------------
do $$ begin perform test_helpers.login('16000000-0000-0000-0000-000000000002'); end $$;  -- dev

select is(
  (select jsonb_path_query_array(data, '$.items[*].id') from public.availability_inputs(
     array['16000000-0000-0000-0000-000000000002'::uuid], current_date, current_date + 6)),
  '["16a00000-0000-0000-0000-000000000002"]'::jsonb,
  'availability_inputs leaves out done tasks'
);

insert into public.daily_updates (user_id, date, yesterday, today_item_ids, status)
values ('16000000-0000-0000-0000-000000000002', private.user_today('16000000-0000-0000-0000-000000000002'),
        'Finished the API',
        array['16a00000-0000-0000-0000-000000000001'::uuid, '16a00000-0000-0000-0000-000000000002'::uuid],
        'on_track');

select is(
  (select today_item_ids from public.daily_updates where user_id = '16000000-0000-0000-0000-000000000002'),
  array['16a00000-0000-0000-0000-000000000002'::uuid],
  'a done task cannot be picked for today'
);

-- ---------------------------------------------------------------------------
-- Reopen
-- ---------------------------------------------------------------------------
select lives_ok(
  $$update public.work_items set status = 'in_progress' where id = '16a00000-0000-0000-0000-000000000001'$$,
  'the assignee can reopen a done task'
);

reset role;
select ok(
  (select closed_at is null and status = 'in_progress'
     from public.work_items where id = '16a00000-0000-0000-0000-000000000001')
  and (select count(*) = 1 from public.item_events
        where work_item_id = '16a00000-0000-0000-0000-000000000001' and event_type = 'reopened'),
  'reopening clears closed_at and writes one reopened event'
);

-- ---------------------------------------------------------------------------
-- RLS: a teammate who is not the assignee cannot change the status
-- ---------------------------------------------------------------------------
do $$ begin perform test_helpers.login('16000000-0000-0000-0000-000000000003'); end $$;  -- mate

update public.work_items set status = 'done' where id = '16a00000-0000-0000-0000-000000000002';

reset role;
select is(
  (select status::text from public.work_items where id = '16a00000-0000-0000-0000-000000000002'),
  'todo', 'a member who is not the assignee cannot change a task''s status'
);

-- ---------------------------------------------------------------------------
-- Service role (seed/import): closed_at is filled for done tasks, a historical time is kept
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{}', true);

insert into public.work_items (id, project_id, title, stage, status, remaining_h, closed_at) values
  ('16a00000-0000-0000-0000-000000000003', '16e00000-0000-0000-0000-000000000001', 'Imported done', 6, 'done', 2, null),
  ('16a00000-0000-0000-0000-000000000004', '16e00000-0000-0000-0000-000000000001', 'Imported done (dated)', 7, 'done', null, '2026-11-02 10:00+05:30');

select ok(
  (select closed_at is not null and remaining_h = 0 from public.work_items where id = '16a00000-0000-0000-0000-000000000003'),
  'a done task inserted without closed_at gets one (and no remaining hours)'
);

select is(
  (select closed_at from public.work_items where id = '16a00000-0000-0000-0000-000000000004'),
  '2026-11-02 10:00+05:30'::timestamptz,
  'the service role may keep a historical closed_at'
);

select * from finish();
rollback;
