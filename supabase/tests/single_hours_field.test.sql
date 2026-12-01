-- pgTAP: migration 0019 – one hours field. remaining_h follows estimate_h on open tasks,
-- is 0 when done and is restored from the estimate on reopen. FR-ITEM-02, FR-AVL-01.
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

insert into auth.users (id, email, aud, role, instance_id) values
  ('19000000-0000-0000-0000-000000000001', 'lead19@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('19000000-0000-0000-0000-000000000002', 'dev19@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
insert into public.projects (id, key, name, client_code) values
  ('19e00000-0000-0000-0000-000000000001', 'PHRS', 'Hours project', 'C-190');
insert into public.project_members (project_id, user_id, project_role) values
  ('19e00000-0000-0000-0000-000000000001', '19000000-0000-0000-0000-000000000001', 'admin'),
  ('19e00000-0000-0000-0000-000000000001', '19000000-0000-0000-0000-000000000002', 'member');

do $$ begin perform test_helpers.login('19000000-0000-0000-0000-000000000001'); end $$;  -- lead
insert into public.work_items (id, project_id, title, assignee_id, stage, estimate_h, remaining_h) values
  ('19a00000-0000-0000-0000-000000000001', '19e00000-0000-0000-0000-000000000001', 'Task', '19000000-0000-0000-0000-000000000002', 4, 2, 7),
  ('19a00000-0000-0000-0000-000000000002', '19e00000-0000-0000-0000-000000000001', 'No estimate', '19000000-0000-0000-0000-000000000002', 4, null, null);

select is(
  (select remaining_h::numeric from public.work_items where id = '19a00000-0000-0000-0000-000000000001'),
  2::numeric, 'a new open task gets hours left equal to its estimate'
);

reset role;
do $$ begin perform test_helpers.login('19000000-0000-0000-0000-000000000002'); end $$;  -- assignee
update public.work_items set estimate_h = 6 where id = '19a00000-0000-0000-0000-000000000001';
select is(
  (select remaining_h::numeric from public.work_items where id = '19a00000-0000-0000-0000-000000000001'),
  6::numeric, 'changing the estimate moves hours left (and so planned load) to the same value'
);

update public.work_items set status = 'done' where id = '19a00000-0000-0000-0000-000000000001';
select is(
  (select remaining_h::numeric from public.work_items where id = '19a00000-0000-0000-0000-000000000001'),
  0::numeric, 'completing a task leaves 0 hours'
);

update public.work_items set status = 'in_progress' where id = '19a00000-0000-0000-0000-000000000001';
select is(
  (select remaining_h::numeric from public.work_items where id = '19a00000-0000-0000-0000-000000000001'),
  6::numeric, 'reopening restores hours left from the estimate'
);

update public.work_items set status = 'done' where id = '19a00000-0000-0000-0000-000000000002';
update public.work_items set status = 'todo' where id = '19a00000-0000-0000-0000-000000000002';
select ok(
  (select remaining_h is null from public.work_items where id = '19a00000-0000-0000-0000-000000000002'),
  'reopening a task without an estimate leaves hours empty (the project default applies)'
);

select throws_ok(
  $$update public.work_items set estimate_h = 0 where id = '19a00000-0000-0000-0000-000000000002'$$,
  '23514', null, 'an estimate of 0 is rejected'
);
select throws_ok(
  $$update public.work_items set estimate_h = 1000 where id = '19a00000-0000-0000-0000-000000000002'$$,
  '23514', null, 'an estimate above 999 h is rejected'
);

reset role;
select ok(
  exists (select 1 from pg_trigger where tgname = 'work_items_hours_sync' and tgrelid = 'public.work_items'::regclass),
  'the hours sync trigger is installed'
);

select * from finish();
rollback;
