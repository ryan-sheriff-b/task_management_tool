-- pgTAP: migration 0014 – standard 45 h week (9 h/day).
begin;
select plan(2);

select is(
  (select column_default from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'hours_per_day'),
  '9',
  'new people default to 9 h/day (45 h/week)'
);

insert into auth.users (id, email, aud, role, instance_id) values
  ('50000000-0000-0000-0000-000000000001', 'week45@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
select is(
  (select hours_per_day::numeric from public.profiles where id = '50000000-0000-0000-0000-000000000001'),
  9::numeric,
  'a newly signed-up person gets 9 h/day'
);

select * from finish();
rollback;
