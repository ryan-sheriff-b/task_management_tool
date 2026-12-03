-- pgTAP: migration 0035 – completed work counts on its work date (due date if earlier than the
-- completion day, else the completion day), in any phase, in availability_inputs. FR-AVL-01/02.
begin;
select plan(6);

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

-- work_date rule
select is(private.work_date('2026-12-01', '2026-12-03 10:00+05:30'), '2026-12-01'::date,
  'an earlier due date is the work date');
select is(private.work_date('2026-12-10', '2026-12-03 10:00+05:30'), '2026-12-03'::date,
  'a later due date: the completion day is the work date');
select is(private.work_date(null, '2026-12-02 20:00+00'), '2026-12-03'::date,
  'the completion day is the company (India) date');

insert into auth.users (id, email, aud, role, instance_id) values
  ('35000000-0000-0000-0000-000000000001', 'dev35@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
insert into public.projects (id, key, name, client_code) values
  ('35e00000-0000-0000-0000-000000000001', 'PCWC', 'Completed work', 'X');
insert into public.project_members (project_id, user_id, project_role) values
  ('35e00000-0000-0000-0000-000000000001', '35000000-0000-0000-0000-000000000001', 'admin');

-- A Backlog task with a 3 h estimate, completed now, due today.
do $$ begin perform test_helpers.login('35000000-0000-0000-0000-000000000001'); end $$;
insert into public.work_items (id, project_id, title, assignee_id, stage, estimate_h, due_date) values
  ('35a00000-0000-0000-0000-000000000001', '35e00000-0000-0000-0000-000000000001', 'Done in backlog',
   '35000000-0000-0000-0000-000000000001', 1, 3, private.company_today());
update public.work_items set status = 'done' where id = '35a00000-0000-0000-0000-000000000001';

select is(
  (select jsonb_path_query_first(data, '$.items[*] ? (@.status == "done") .work_date') #>> '{}'
     from public.availability_inputs(array['35000000-0000-0000-0000-000000000001'::uuid],
                                     private.company_today(), private.company_today())),
  private.company_today()::text,
  'a task completed today appears in availability with today as its work date'
);
select is(
  (select (jsonb_path_query_first(data, '$.items[*] ? (@.status == "done") .estimate_h'))::text::numeric
     from public.availability_inputs(array['35000000-0000-0000-0000-000000000001'::uuid],
                                     private.company_today(), private.company_today())),
  3::numeric,
  'completed Backlog work is included with its estimate'
);
select is(
  (select jsonb_array_length(jsonb_path_query_array(data, '$.items[*] ? (@.status == "done")'))
     from public.availability_inputs(array['35000000-0000-0000-0000-000000000001'::uuid],
                                     private.company_today() + 7, private.company_today() + 11)),
  0,
  'completed work outside the period is not included'
);
reset role;

select * from finish();
rollback;
