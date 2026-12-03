-- pgTAP: migration 0032 – task and project descriptions; changes recorded in task history; limits.
-- FR-ITEM-01, FR-PROJ-01, FR-HIST-04.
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

insert into auth.users (id, email, aud, role, instance_id) values
  ('32000000-0000-0000-0000-000000000001', 'lead32@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('32000000-0000-0000-0000-000000000002', 'dev32@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
insert into public.projects (id, key, name, client_code, description) values
  ('32e00000-0000-0000-0000-000000000001', 'PDSC', 'Descriptions', 'C-320', 'Payroll integration for the client');
insert into public.project_members (project_id, user_id, project_role) values
  ('32e00000-0000-0000-0000-000000000001', '32000000-0000-0000-0000-000000000001', 'admin'),
  ('32e00000-0000-0000-0000-000000000001', '32000000-0000-0000-0000-000000000002', 'member');
insert into public.work_items (id, project_id, title, assignee_id, stage, description) values
  ('32a00000-0000-0000-0000-000000000001', '32e00000-0000-0000-0000-000000000001', 'Task', '32000000-0000-0000-0000-000000000002', 1, 'First draft');

select is((select description from public.projects where id = '32e00000-0000-0000-0000-000000000001'),
  'Payroll integration for the client', 'a project stores its description');

-- The assignee may edit the description; the change is recorded with before and after.
do $$ begin perform test_helpers.login('32000000-0000-0000-0000-000000000002'); end $$;
update public.work_items set description = 'Second draft' where id = '32a00000-0000-0000-0000-000000000001';
reset role;
select is(
  (select (before ->> 'description') || ' > ' || (after ->> 'description') from public.item_events
    where work_item_id = '32a00000-0000-0000-0000-000000000001' and event_type = 'description_changed'
      and actor_id = '32000000-0000-0000-0000-000000000002'),
  'First draft > Second draft', 'a description change is recorded in the task history with the actor'
);

select throws_ok(
  $$update public.work_items set description = repeat('x', 5001) where id = '32a00000-0000-0000-0000-000000000001'$$,
  '23514', null, 'a task description over 5000 characters is rejected'
);
select throws_ok(
  $$update public.work_items set description = '' where id = '32a00000-0000-0000-0000-000000000001'$$,
  '23514', null, 'an empty description is stored as null, not as empty text'
);
select throws_ok(
  $$update public.projects set description = repeat('x', 2001) where id = '32e00000-0000-0000-0000-000000000001'$$,
  '23514', null, 'a project description over 2000 characters is rejected'
);

select * from finish();
rollback;
