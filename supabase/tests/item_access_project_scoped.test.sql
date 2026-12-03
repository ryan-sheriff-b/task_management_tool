-- pgTAP: migration 0020 – item edit/manage rights follow the item's own project only.
-- A member of project A who is Lead (admin) of project B must not edit A's items, even when the
-- assignee is also in B. Requirements: FR-ITEM-02, FR-TEAM-02, NFR-02.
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

-- lead: member of IAPA, admin of IAPB · dev: member of both, assignee of the IAPA item ·
-- pm: admin of IAPA.
insert into auth.users (id, email, aud, role, instance_id) values
  ('20000000-0000-0000-0000-000000000001', 'iap-lead@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('20000000-0000-0000-0000-000000000002', 'iap-dev@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('20000000-0000-0000-0000-000000000003', 'iap-pm@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

insert into public.projects (id, key, name, client_code) values
  ('20e00000-0000-0000-0000-00000000000a', 'IAPA', 'Item access A', 'C-2001'),
  ('20e00000-0000-0000-0000-00000000000b', 'IAPB', 'Item access B', 'C-2002');

insert into public.project_members (project_id, user_id, project_role) values
  ('20e00000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-000000000001', 'member'),
  ('20e00000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-000000000002', 'member'),
  ('20e00000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-000000000003', 'admin'),
  ('20e00000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-000000000001', 'admin'),
  ('20e00000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-000000000002', 'member');

insert into public.work_items (id, project_id, title, assignee_id, stage, estimate_h) values
  ('20a00000-0000-0000-0000-000000000001', '20e00000-0000-0000-0000-00000000000a', 'Original title', '20000000-0000-0000-0000-000000000002', 3, 2);

-- The Lead of B is still a "lead of" dev (people-level helper unchanged) ...
do $$ begin perform test_helpers.login('20000000-0000-0000-0000-000000000001'); end $$;
select ok(private.is_team_lead_of('20000000-0000-0000-0000-000000000002'), 'Lead of B counts as lead of dev (people-level)');
-- ... but has no item rights on A.
select ok(
  not private.can_edit_item('20e00000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-000000000002'),
  'Lead of B cannot edit an A item assigned to a shared member'
);
select ok(
  not private.can_manage_item('20e00000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-000000000002'),
  'Lead of B cannot manage an A item assigned to a shared member'
);
update public.work_items set title = 'Hijacked', stage = 5
  where id = '20a00000-0000-0000-0000-000000000001';
reset role;
select is(
  (select title || '/' || stage from public.work_items where id = '20a00000-0000-0000-0000-000000000001'),
  'Original title/3',
  'an update by the Lead of B changes nothing on the A item'
);

-- The Lead of B can still see the A item (plain member of A).
do $$ begin perform test_helpers.login('20000000-0000-0000-0000-000000000001'); end $$;
select is(
  (select count(*)::int from public.work_items where id = '20a00000-0000-0000-0000-000000000001'),
  1, 'a plain member of A can still read A items'
);
reset role;

-- The assignee can still edit their own item.
do $$ begin perform test_helpers.login('20000000-0000-0000-0000-000000000002'); end $$;
select ok(
  private.can_edit_item('20e00000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-000000000002'),
  'the assignee can edit their own item'
);
reset role;

-- The admin of A keeps full rights.
do $$ begin perform test_helpers.login('20000000-0000-0000-0000-000000000003'); end $$;
update public.work_items set title = 'Renamed by Lead of A'
  where id = '20a00000-0000-0000-0000-000000000001';
reset role;
select is(
  (select title from public.work_items where id = '20a00000-0000-0000-0000-000000000001'),
  'Renamed by Lead of A',
  'the admin of the item''s own project can still rename it'
);

-- anon still cannot run the helpers.
select ok(
  not has_function_privilege('anon', 'private.can_manage_item(uuid, uuid)', 'EXECUTE'),
  'anon cannot execute can_manage_item'
);

select * from finish();
rollback;
