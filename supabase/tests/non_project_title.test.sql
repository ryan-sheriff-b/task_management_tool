-- pgTAP: migration 0034 – non-project time has a required title and an optional description.
-- FR-AVL-01.
begin;
select plan(4);

insert into auth.users (id, email, aud, role, instance_id) values
  ('34000000-0000-0000-0000-000000000001', 'np34@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

select lives_ok(
  $$insert into public.non_project_time (user_id, date, category, hours, title, description)
    values ('34000000-0000-0000-0000-000000000001', '2026-12-08', 'pre_sales', 2, 'Client demo', 'Payroll module walkthrough')$$,
  'non-project time is saved with a title and a description'
);
select throws_ok(
  $$insert into public.non_project_time (user_id, date, category, hours)
    values ('34000000-0000-0000-0000-000000000001', '2026-12-08', 'training', 1)$$,
  '23502', null, 'a title is required'
);
select throws_ok(
  $$insert into public.non_project_time (user_id, date, category, hours, title)
    values ('34000000-0000-0000-0000-000000000001', '2026-12-08', 'training', 1, '   ')$$,
  '23514', null, 'a blank title is rejected'
);
select throws_ok(
  $$insert into public.non_project_time (user_id, date, category, hours, title, description)
    values ('34000000-0000-0000-0000-000000000001', '2026-12-08', 'training', 1, 'Course', repeat('x', 1001))$$,
  '23514', null, 'a description over 1000 characters is rejected'
);

select * from finish();
rollback;
