-- pgTAP: migration 0013 – manual allocation % removed; planned load comes from task hours.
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
  ('50000000-0000-0000-0000-000000000001', 'da-dev@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
insert into public.projects (id, key, name, client_code) values
  ('e5000000-0000-0000-0000-000000000001', 'PDAL', 'Drop allocations', 'C-501');
insert into public.project_members (project_id, user_id, project_role) values
  ('e5000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'member');
insert into public.work_items (project_id, title, assignee_id, stage, remaining_h)
values ('e5000000-0000-0000-0000-000000000001', 'Task', '50000000-0000-0000-0000-000000000001', 4, 6);

select ok(to_regclass('public.allocations') is null, 'the allocations table is gone');

select ok(
  to_regprocedure('public.set_week_allocations(date, text, jsonb)') is null,
  'set_week_allocations is gone'
);

select ok(
  to_regprocedure('public.allocation_intervals(uuid[])') is null
    and to_regprocedure('private.allocation_intervals(uuid[])') is null,
  'allocation_intervals is gone (public and private)'
);

select ok(
  to_regprocedure('private.check_planned_allocation_cap()') is null
    and to_regprocedure('private.guard_allocation_write()') is null,
  'the allocation guard and planned-limit trigger functions are gone'
);

select ok(
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'app_settings' and column_name = 'planned_allocation_cap'
  ),
  'the planned limit setting is kept'
);

do $$ begin perform test_helpers.login('50000000-0000-0000-0000-000000000001'); end $$;  -- dev (self)

select is(
  (select count(*)::int from public.availability_inputs(
     array['50000000-0000-0000-0000-000000000001'::uuid], current_date, current_date + 6)),
  1,
  'availability_inputs still returns a row for a person the caller may view'
);

select ok(
  (select not (data ? 'allocations') from public.availability_inputs(
     array['50000000-0000-0000-0000-000000000001'::uuid], current_date, current_date + 6)),
  'availability_inputs no longer returns allocations'
);

select is(
  (select jsonb_array_length(data -> 'items') from public.availability_inputs(
     array['50000000-0000-0000-0000-000000000001'::uuid], current_date, current_date + 6)),
  1,
  'availability_inputs still returns the person''s open items (planned load)'
);

select * from finish();
rollback;
