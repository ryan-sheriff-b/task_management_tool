-- pgTAP: migration 0038 – daily updates keep a Today note (≤ 2000). FR-UPD-01.
begin;
select plan(2);

insert into auth.users (id, email, aud, role, instance_id) values
  ('38000000-0000-0000-0000-000000000001', 'du38@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

select lives_ok(
  $$insert into public.daily_updates (user_id, date, today_text)
    values ('38000000-0000-0000-0000-000000000001', current_date, 'Continue @PAY-12, review @PAY-14')$$,
  'a Today note with task mentions is saved'
);
select throws_ok(
  $$update public.daily_updates set today_text = repeat('x', 2001) where user_id = '38000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'a Today note over 2000 characters is rejected'
);

select * from finish();
rollback;
