-- pgTAP: migration 0036 – optional, well-formed, unique Rocketlane project ID. FR-PROJ-01.
begin;
select plan(4);

insert into public.projects (id, key, name, client_code, rocketlane_project_id) values
  ('36e00000-0000-0000-0000-000000000001', 'PRL1', 'RL one', 'X', '102345');

select lives_ok(
  $$insert into public.projects (id, key, name, client_code) values ('36e00000-0000-0000-0000-000000000002', 'PRL2', 'RL two', 'X')$$,
  'the Rocketlane project ID is optional'
);
select throws_ok(
  $$update public.projects set rocketlane_project_id = '102345' where id = '36e00000-0000-0000-0000-000000000002'$$,
  '23505', null, 'two projects cannot share a Rocketlane project ID'
);
select throws_ok(
  $$update public.projects set rocketlane_project_id = 'bad id!' where id = '36e00000-0000-0000-0000-000000000002'$$,
  '23514', null, 'spaces and symbols are rejected'
);
select lives_ok(
  $$update public.projects set rocketlane_project_id = 'RL_2024-07' where id = '36e00000-0000-0000-0000-000000000002'$$,
  'letters, digits, dashes and underscores are accepted'
);

select * from finish();
rollback;
