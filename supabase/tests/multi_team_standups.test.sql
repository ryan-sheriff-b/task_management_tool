-- pgTAP: migration 0010 – cross-team ("all teams") standup sessions.
begin;
select plan(8);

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

-- lead2x leads teams A and B; leadA leads only A; memberB is in B; outsider is in no team.
insert into auth.users (id, email, aud, role, instance_id) values
  ('40000000-0000-0000-0000-000000000001', 'mt-lead2x@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('40000000-0000-0000-0000-000000000002', 'mt-leada@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('40000000-0000-0000-0000-000000000003', 'mt-memberb@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('40000000-0000-0000-0000-000000000004', 'mt-outsider@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

insert into public.teams (id, name) values
  ('f4000000-0000-0000-0000-00000000000a', 'MT team A'),
  ('f4000000-0000-0000-0000-00000000000b', 'MT team B');
insert into public.team_leads (team_id, user_id) values
  ('f4000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-000000000001'),
  ('f4000000-0000-0000-0000-00000000000b', '40000000-0000-0000-0000-000000000001'),
  ('f4000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-000000000002');
insert into public.team_members (team_id, user_id) values
  ('f4000000-0000-0000-0000-00000000000b', '40000000-0000-0000-0000-000000000003');

-- Shape constraint (as postgres).
select throws_ok(
  $$insert into public.standup_sessions (team_id, team_ids, date)
    values ('f4000000-0000-0000-0000-00000000000a', array['f4000000-0000-0000-0000-00000000000b'::uuid], current_date)$$,
  '23514', null, 'a session cannot have both a team and a team list'
);
select throws_ok(
  $$insert into public.standup_sessions (team_id, team_ids, date) values (null, '{}', current_date)$$,
  '23514', null, 'a session must cover at least one team'
);

-- Lead of both teams starts an all-teams session.
do $$ begin perform test_helpers.login('40000000-0000-0000-0000-000000000001'); end $$;
select lives_ok(
  $$insert into public.standup_sessions (id, team_id, team_ids, date, created_by)
    values ('c4000000-0000-0000-0000-000000000001', null,
            array['f4000000-0000-0000-0000-00000000000a'::uuid, 'f4000000-0000-0000-0000-00000000000b'::uuid],
            current_date, '40000000-0000-0000-0000-000000000001')$$,
  'a lead of every covered team can start a cross-team standup'
);

-- team_ids cannot be changed afterwards.
update public.standup_sessions set team_ids = array['f4000000-0000-0000-0000-00000000000a'::uuid]
  where id = 'c4000000-0000-0000-0000-000000000001';
select is(
  (select cardinality(team_ids) from public.standup_sessions where id = 'c4000000-0000-0000-0000-000000000001'),
  2,
  'the covered teams cannot be changed after the session starts'
);

-- A lead of only team A cannot include team B.
reset role;
do $$ begin perform test_helpers.login('40000000-0000-0000-0000-000000000002'); end $$;
select throws_ok(
  $$insert into public.standup_sessions (team_id, team_ids, date, created_by)
    values (null, array['f4000000-0000-0000-0000-00000000000a'::uuid, 'f4000000-0000-0000-0000-00000000000b'::uuid],
            current_date, '40000000-0000-0000-0000-000000000002')$$,
  '42501', null, 'a lead cannot start a standup covering a team they do not lead'
);
select is(
  (select count(*)::int from public.standup_sessions where id = 'c4000000-0000-0000-0000-000000000001'),
  1,
  'a lead of one covered team can read the cross-team session'
);

-- A member of team B can read it; an outsider cannot.
reset role;
do $$ begin perform test_helpers.login('40000000-0000-0000-0000-000000000003'); end $$;
select is(
  (select count(*)::int from public.standup_sessions where id = 'c4000000-0000-0000-0000-000000000001'),
  1,
  'a member of any covered team can read the cross-team session'
);

reset role;
do $$ begin perform test_helpers.login('40000000-0000-0000-0000-000000000004'); end $$;
select is(
  (select count(*)::int from public.standup_sessions where id = 'c4000000-0000-0000-0000-000000000001'),
  0,
  'someone outside the covered teams cannot read it'
);

select * from finish();
rollback;
