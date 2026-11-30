-- pgTAP: migration 0009 – the service role may supply historical timestamps; users may not.
begin;
select plan(6);

insert into auth.users (id, email, aud, role, instance_id) values
  ('30000000-0000-0000-0000-000000000001', 'ts-pm@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
insert into public.projects (id, key, name, client_code) values
  ('e3000000-0000-0000-0000-000000000001', 'PTSX', 'Timestamps', 'C-900');
insert into public.project_members (project_id, user_id, project_role) values
  ('e3000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'admin');
insert into public.work_items (id, project_id, title, assignee_id, stage)
values ('a3000000-0000-0000-0000-000000000001', 'e3000000-0000-0000-0000-000000000001', 'Item',
        '30000000-0000-0000-0000-000000000001', 4);

-- As the service role / database session (auth.uid() is null): timestamps are kept.
insert into public.item_events (work_item_id, event_type, actor_id, at, comment)
values ('a3000000-0000-0000-0000-000000000001', 'comment', '30000000-0000-0000-0000-000000000001',
        '2026-11-02 10:00+05:30', 'historical');
select is(
  (select at from public.item_events where comment = 'historical'),
  '2026-11-02 10:00+05:30'::timestamptz,
  'the service role can write an event with its original time'
);

insert into public.blockers (id, work_item_id, raised_by, description, raised_at)
values ('b3000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000001',
        '30000000-0000-0000-0000-000000000001', 'Old blocker', '2026-11-03 10:00+05:30');
update public.blockers set resolved_at = '2026-11-04 12:00+05:30', note = 'done'
  where id = 'b3000000-0000-0000-0000-000000000001';
select is(
  (select resolved_at from public.blockers where id = 'b3000000-0000-0000-0000-000000000001'),
  '2026-11-04 12:00+05:30'::timestamptz,
  'the service role can record when a blocker was resolved'
);

insert into public.teams (id, name) values ('f3000000-0000-0000-0000-000000000001', 'TS team');
insert into public.standup_sessions (id, team_id, date, started_at, ended_at, created_by)
values ('c3000000-0000-0000-0000-000000000001', 'f3000000-0000-0000-0000-000000000001', '2026-11-27',
        '2026-11-27 10:00+05:30', '2026-11-27 10:14+05:30', '30000000-0000-0000-0000-000000000001');
select is(
  (select ended_at - started_at from public.standup_sessions where id = 'c3000000-0000-0000-0000-000000000001'),
  interval '14 minutes',
  'the service role can record a past standup session'
);

-- As a signed-in user: times are forced to now().
set local role authenticated;
do $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', '30000000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
end
$$;

insert into public.item_events (work_item_id, event_type, actor_id, at, comment)
values ('a3000000-0000-0000-0000-000000000001', 'comment', '30000000-0000-0000-0000-000000000001',
        '2020-01-01 00:00+00', 'backdated by a user');
select is(
  (select at from public.item_events where comment = 'backdated by a user'),
  now(),
  'a user cannot back-date a comment'
);

insert into public.blockers (id, work_item_id, raised_by, description, raised_at)
values ('b3000000-0000-0000-0000-000000000002', 'a3000000-0000-0000-0000-000000000001',
        '30000000-0000-0000-0000-000000000001', 'New blocker', '2020-01-01 00:00+00');
select is(
  (select raised_at from public.blockers where id = 'b3000000-0000-0000-0000-000000000002'),
  now(),
  'a user cannot back-date a blocker'
);

update public.blockers set resolved_at = '2020-01-02 00:00+00'
  where id = 'b3000000-0000-0000-0000-000000000002';
select is(
  (select resolved_at from public.blockers where id = 'b3000000-0000-0000-0000-000000000002'),
  now(),
  'a user''s resolve time is always now()'
);

select * from finish();
rollback;
