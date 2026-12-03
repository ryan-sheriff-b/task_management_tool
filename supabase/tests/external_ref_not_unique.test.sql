-- pgTAP: migration 0037 – two tasks in one project may share an external reference. FR-ITEM-01.
begin;
select plan(2);

insert into public.projects (id, key, name, client_code) values
  ('37e00000-0000-0000-0000-000000000001', 'PXRF', 'External refs', 'X');
insert into public.work_items (project_id, title, stage, external_ref) values
  ('37e00000-0000-0000-0000-000000000001', 'First', 1, 'https://example.atlassian.net/browse/PAY-12');

select lives_ok(
  $$insert into public.work_items (project_id, title, stage, external_ref)
    values ('37e00000-0000-0000-0000-000000000001', 'Second', 1, 'https://example.atlassian.net/browse/PAY-12')$$,
  'a second task may use the same external reference'
);
select hasnt_index('public', 'work_items', 'work_items_project_external_ref_key', 'the unique index is gone');

select * from finish();
rollback;
