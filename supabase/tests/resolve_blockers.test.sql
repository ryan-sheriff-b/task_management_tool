-- pgTAP: migration 0029 – who may resolve a blocker. Requirements: FR-BLK-01/02, NFR-02.
begin;
select plan(5);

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

-- lead: admin of RBLA · dev: assignee · peer: another member.
insert into auth.users (id, email, aud, role, instance_id) values
  ('29000000-0000-0000-0000-000000000001', 'rbl-lead@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('29000000-0000-0000-0000-000000000002', 'rbl-dev@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('29000000-0000-0000-0000-000000000003', 'rbl-peer@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

insert into public.projects (id, key, name, client_code) values
  ('29e00000-0000-0000-0000-00000000000a', 'RBLA', 'Resolve blockers', 'C-2901');
insert into public.project_members (project_id, user_id, project_role) values
  ('29e00000-0000-0000-0000-00000000000a', '29000000-0000-0000-0000-000000000001', 'admin'),
  ('29e00000-0000-0000-0000-00000000000a', '29000000-0000-0000-0000-000000000002', 'member'),
  ('29e00000-0000-0000-0000-00000000000a', '29000000-0000-0000-0000-000000000003', 'member');

insert into public.work_items (id, project_id, title, assignee_id, stage, estimate_h) values
  ('29a00000-0000-0000-0000-000000000001', '29e00000-0000-0000-0000-00000000000a', 'Blocked task', '29000000-0000-0000-0000-000000000002', 4, 2);

-- Two blockers raised by the Lead, no owner.
insert into public.blockers (id, work_item_id, raised_by, category, description) values
  ('29b00000-0000-0000-0000-000000000001', '29a00000-0000-0000-0000-000000000001', '29000000-0000-0000-0000-000000000001', 'access', 'Waiting for VPN'),
  ('29b00000-0000-0000-0000-000000000002', '29a00000-0000-0000-0000-000000000001', '29000000-0000-0000-0000-000000000001', 'client', 'Waiting for client data');

-- Another member who neither raised, owns nor is assigned cannot resolve.
do $$ begin perform test_helpers.login('29000000-0000-0000-0000-000000000003'); end $$;
update public.blockers set resolved_at = now() where id = '29b00000-0000-0000-0000-000000000001';
reset role;
select is(
  (select resolved_at from public.blockers where id = '29b00000-0000-0000-0000-000000000001'),
  null::timestamptz, 'a member who is not raiser, owner or assignee cannot resolve'
);

-- The assignee can resolve a blocker someone else raised on their task.
do $$ begin perform test_helpers.login('29000000-0000-0000-0000-000000000002'); end $$;
select ok(
  private.can_manage_blocker('29a00000-0000-0000-0000-000000000001', '29000000-0000-0000-0000-000000000001', null),
  'the task''s assignee may manage its blockers'
);
update public.blockers set resolved_at = now(), note = 'VPN access granted' where id = '29b00000-0000-0000-0000-000000000001';
reset role;
select isnt(
  (select resolved_at from public.blockers where id = '29b00000-0000-0000-0000-000000000001'),
  null::timestamptz, 'the assignee resolved it'
);
select ok(
  (select is_blocked from public.work_items where id = '29a00000-0000-0000-0000-000000000001'),
  'the task stays blocked while another blocker is open'
);

-- The Lead still can.
do $$ begin perform test_helpers.login('29000000-0000-0000-0000-000000000001'); end $$;
update public.blockers set resolved_at = now() where id = '29b00000-0000-0000-0000-000000000002';
reset role;
select ok(
  not (select is_blocked from public.work_items where id = '29a00000-0000-0000-0000-000000000001'),
  'the Lead resolves the last blocker and the task is no longer blocked'
);

select * from finish();
rollback;
