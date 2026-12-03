-- pgTAP: migration 0025 – re-send invitations, leave date rules, type / external-ref history.
-- Requirements: FR-TEAM-01, FR-TEAM-03, FR-AVL-01, FR-HIST-01/04, NFR-06.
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

-- sys: system admin · lead: admin of RLHA · dev: member · other: unrelated user.
insert into auth.users (id, email, aud, role, instance_id) values
  ('25000000-0000-0000-0000-000000000001', 'rlh-sys@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('25000000-0000-0000-0000-000000000002', 'rlh-lead@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('25000000-0000-0000-0000-000000000003', 'rlh-dev@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('25000000-0000-0000-0000-000000000004', 'rlh-other@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
update public.profiles set global_role = 'system_admin' where id = '25000000-0000-0000-0000-000000000001';
update public.profiles set timezone = 'UTC' where id::text like '25000000%';

insert into public.projects (id, key, name, client_code) values
  ('25e00000-0000-0000-0000-00000000000a', 'RLHA', 'Resend leave history', 'C-2501');
insert into public.project_members (project_id, user_id, project_role) values
  ('25e00000-0000-0000-0000-00000000000a', '25000000-0000-0000-0000-000000000002', 'admin'),
  ('25e00000-0000-0000-0000-00000000000a', '25000000-0000-0000-0000-000000000003', 'member');

-- ===========================================================================
-- 1. Re-send invitations. One expired invitation by the Lead, one accepted, one revoked.
-- ===========================================================================
insert into public.invitations (id, email, invited_by, created_at, expires_at, accepted_at, revoked_at) values
  ('25b00000-0000-0000-0000-000000000001', 'expired@standuphub.test', '25000000-0000-0000-0000-000000000002', now() - interval '20 days', now() - interval '6 days', null, null),
  ('25b00000-0000-0000-0000-000000000002', 'accepted@standuphub.test', '25000000-0000-0000-0000-000000000002', now() - interval '3 days', now() + interval '11 days', now(), null),
  ('25b00000-0000-0000-0000-000000000003', 'revoked@standuphub.test', '25000000-0000-0000-0000-000000000002', now() - interval '3 days', now() + interval '11 days', null, now());

-- Since 0027 only system admins re-send, even the Lead who sent it cannot.
do $$ begin perform test_helpers.login('25000000-0000-0000-0000-000000000002'); end $$;
select throws_ok(
  $$select public.resend_invitation('25b00000-0000-0000-0000-000000000001')$$,
  '42501', 'Only system administrators can invite people.',
  'a Lead cannot re-send an invitation, even their own (0027)'
);
reset role;

do $$ begin perform test_helpers.login('25000000-0000-0000-0000-000000000001'); end $$;
select lives_ok(
  $$select public.resend_invitation('25b00000-0000-0000-0000-000000000001')$$,
  'a system admin can re-send an expired invitation'
);
select throws_ok(
  $$select public.resend_invitation('25b00000-0000-0000-0000-000000000002')$$,
  '22023', 'Only pending or expired invitations can be re-sent.', 'an accepted invitation cannot be re-sent'
);
select throws_ok(
  $$select public.resend_invitation('25b00000-0000-0000-0000-000000000003')$$,
  '22023', 'Only pending or expired invitations can be re-sent.', 'a revoked invitation cannot be re-sent'
);
reset role;

select ok(
  (select expires_at between now() + interval '13 days 23 hours' and now() + interval '14 days 1 minute'
     from public.invitations where id = '25b00000-0000-0000-0000-000000000001'),
  'a re-sent invitation is valid for another 14 days'
);
select is(
  (select count(*)::int from public.audit_log
    where action = 'invite_resend' and entity_id = '25b00000-0000-0000-0000-000000000001'
      and actor_id = '25000000-0000-0000-0000-000000000001'),
  1, 'the re-send is audited with the system admin as actor'
);
select ok(
  not has_function_privilege('anon', 'public.resend_invitation(uuid)', 'EXECUTE'),
  'anon cannot re-send invitations'
);

-- ===========================================================================
-- 2. Leave dates. next_monday is always a future weekday.
-- ===========================================================================
create function test_helpers.next_monday() returns date language sql stable
as $$ select current_date + (8 - extract(isodow from current_date)::int) $$;
-- Called inside statements run as the authenticated role.
grant usage on schema test_helpers to authenticated;
grant execute on function test_helpers.next_monday() to authenticated;

do $$ begin perform test_helpers.login('25000000-0000-0000-0000-000000000003'); end $$;
select lives_ok(
  $$insert into public.leave (user_id, date, portion) values ('25000000-0000-0000-0000-000000000003', test_helpers.next_monday(), 1)$$,
  'leave on a future working day is accepted'
);
select throws_ok(
  $$insert into public.leave (user_id, date, portion) values ('25000000-0000-0000-0000-000000000003', current_date - 7, 1)$$,
  '23514', 'leave cannot be in the past', 'leave in the past is refused'
);
select throws_ok(
  $$insert into public.leave (user_id, date, portion) values ('25000000-0000-0000-0000-000000000003', test_helpers.next_monday() + 5, 1)$$,
  '23514', 'leave can only be taken on working days (Monday to Friday)', 'leave on a Saturday is refused'
);
select throws_ok(
  $$insert into public.leave (user_id, date, portion) values ('25000000-0000-0000-0000-000000000003', test_helpers.next_monday() + 7 * 60, 1)$$,
  '23514', 'leave can be planned up to one year ahead', 'leave more than a year ahead is refused'
);
reset role;

do $$ begin perform test_helpers.login('25000000-0000-0000-0000-000000000002'); end $$;
select throws_ok(
  $$insert into public.leave (user_id, date, portion) values ('25000000-0000-0000-0000-000000000003', test_helpers.next_monday() + 6, 0.5)$$,
  '23514', 'leave can only be taken on working days (Monday to Friday)', 'a Lead cannot enter weekend leave for someone either'
);
reset role;

-- ===========================================================================
-- 3. History: type and external reference.
-- ===========================================================================
insert into public.work_items (id, project_id, title, type, assignee_id, stage, estimate_h) values
  ('25a00000-0000-0000-0000-000000000001', '25e00000-0000-0000-0000-00000000000a', 'History task', 'task', '25000000-0000-0000-0000-000000000003', 2, 2);

do $$ begin perform test_helpers.login('25000000-0000-0000-0000-000000000002'); end $$;
update public.work_items set type = 'bug', external_ref = 'JIRA-42' where id = '25a00000-0000-0000-0000-000000000001';
update public.work_items set estimate_h = 3 where id = '25a00000-0000-0000-0000-000000000001';
reset role;

select is(
  (select (before ->> 'type') || '>' || (after ->> 'type') from public.item_events
    where work_item_id = '25a00000-0000-0000-0000-000000000001' and event_type = 'type_changed'
      and actor_id = '25000000-0000-0000-0000-000000000002'),
  'task>bug', 'a type change is recorded with before, after and actor'
);
select is(
  (select coalesce(before ->> 'external_ref', '(none)') || '>' || (after ->> 'external_ref') from public.item_events
    where work_item_id = '25a00000-0000-0000-0000-000000000001' and event_type = 'external_ref_changed'),
  '(none)>JIRA-42', 'an external reference change is recorded'
);
select is(
  (select count(*)::int from public.item_events
    where work_item_id = '25a00000-0000-0000-0000-000000000001' and event_type = 'estimate_changed'),
  1, 'an estimate change is still recorded'
);
select is(
  (select count(*)::int from public.item_events
    where work_item_id = '25a00000-0000-0000-0000-000000000001' and event_type = 'remaining_changed'),
  0, 'no redundant remaining_changed row is written'
);

select * from finish();
rollback;
