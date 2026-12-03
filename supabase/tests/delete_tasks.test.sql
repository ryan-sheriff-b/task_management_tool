-- pgTAP: migration 0031 – permanent task delete by the project Lead or a system admin only; not in
-- archived projects; history and blockers go with the task; a snapshot is audited. FR-ITEM-01, NFR-06.
begin;
select plan(9);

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

-- lead: Lead of P31 · dev: member and assignee · other: Lead of another project · sys: system admin.
insert into auth.users (id, email, aud, role, instance_id) values
  ('31000000-0000-0000-0000-000000000001', 'lead31@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('31000000-0000-0000-0000-000000000002', 'dev31@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('31000000-0000-0000-0000-000000000003', 'other31@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('31000000-0000-0000-0000-000000000004', 'sys31@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
update public.profiles set global_role = 'system_admin' where id = '31000000-0000-0000-0000-000000000004';

insert into public.projects (id, key, name, client_code) values
  ('31e00000-0000-0000-0000-00000000000a', 'PDLA', 'Delete project A', 'C-311'),
  ('31e00000-0000-0000-0000-00000000000b', 'PDLB', 'Delete project B', 'C-312');
insert into public.project_members (project_id, user_id, project_role) values
  ('31e00000-0000-0000-0000-00000000000a', '31000000-0000-0000-0000-000000000001', 'admin'),
  ('31e00000-0000-0000-0000-00000000000a', '31000000-0000-0000-0000-000000000002', 'member'),
  ('31e00000-0000-0000-0000-00000000000b', '31000000-0000-0000-0000-000000000003', 'admin');

insert into public.work_items (id, project_id, title, assignee_id, stage) values
  ('31a00000-0000-0000-0000-000000000001', '31e00000-0000-0000-0000-00000000000a', 'Delete me', '31000000-0000-0000-0000-000000000002', 1),
  ('31a00000-0000-0000-0000-000000000002', '31e00000-0000-0000-0000-00000000000a', 'Sysadmin deletes me', null, 1),
  ('31a00000-0000-0000-0000-000000000003', '31e00000-0000-0000-0000-00000000000a', 'Archived task', null, 1);
insert into public.blockers (work_item_id, description) values
  ('31a00000-0000-0000-0000-000000000001', 'Waiting on access');

-- The assignee cannot delete their own task.
do $$ begin perform test_helpers.login('31000000-0000-0000-0000-000000000002'); end $$;
delete from public.work_items where id = '31a00000-0000-0000-0000-000000000001';
reset role;
select is((select count(*)::int from public.work_items where id = '31a00000-0000-0000-0000-000000000001'), 1,
  'the assignee cannot delete a task');

-- A Lead of another project cannot delete it.
do $$ begin perform test_helpers.login('31000000-0000-0000-0000-000000000003'); end $$;
delete from public.work_items where id = '31a00000-0000-0000-0000-000000000001';
reset role;
select is((select count(*)::int from public.work_items where id = '31a00000-0000-0000-0000-000000000001'), 1,
  'a Lead of another project cannot delete it');

-- The project Lead can; history and blockers go with it; a snapshot is audited.
do $$ begin perform test_helpers.login('31000000-0000-0000-0000-000000000001'); end $$;
select lives_ok($$delete from public.work_items where id = '31a00000-0000-0000-0000-000000000001'$$,
  'the project Lead can delete a task');
reset role;
select is((select count(*)::int from public.work_items where id = '31a00000-0000-0000-0000-000000000001'), 0,
  'the task is gone');
select is((select count(*)::int from public.item_events where work_item_id = '31a00000-0000-0000-0000-000000000001')
        + (select count(*)::int from public.blockers where work_item_id = '31a00000-0000-0000-0000-000000000001'), 0,
  'its history and blockers are removed with it');
select is(
  (select detail -> 'before' ->> 'title' from public.audit_log
    where entity = 'work_items' and action = 'delete' and entity_id = '31a00000-0000-0000-0000-000000000001'
      and actor_id = '31000000-0000-0000-0000-000000000001'),
  'Delete me', 'the audit log keeps a snapshot of the deleted task and who deleted it');

-- A system admin can delete any task.
do $$ begin perform test_helpers.login('31000000-0000-0000-0000-000000000004'); end $$;
delete from public.work_items where id = '31a00000-0000-0000-0000-000000000002';
reset role;
select is((select count(*)::int from public.work_items where id = '31a00000-0000-0000-0000-000000000002'), 0,
  'a system admin can delete a task');

-- Nobody deletes tasks of an archived project.
update public.projects set archived_at = now() where id = '31e00000-0000-0000-0000-00000000000a';
do $$ begin perform test_helpers.login('31000000-0000-0000-0000-000000000004'); end $$;
delete from public.work_items where id = '31a00000-0000-0000-0000-000000000003';
reset role;
select is((select count(*)::int from public.work_items where id = '31a00000-0000-0000-0000-000000000003'), 1,
  'tasks of an archived project cannot be deleted');

select ok(not has_table_privilege('anon', 'public.work_items', 'DELETE'), 'anon cannot delete tasks');

select * from finish();
rollback;
