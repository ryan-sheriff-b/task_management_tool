-- pgTAP: migration 0033 – client codes are generated as INT-0001, INT-0002, … in order, any value
-- sent on insert is ignored, and the code cannot be changed. FR-PROJ-01, NFR-06.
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
  ('33000000-0000-0000-0000-000000000001', 'sys33@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
update public.profiles set global_role = 'system_admin' where id = '33000000-0000-0000-0000-000000000001';

do $$ begin perform test_helpers.login('33000000-0000-0000-0000-000000000001'); end $$;
insert into public.projects (id, key, name, client_code) values
  ('33e00000-0000-0000-0000-000000000001', 'PCC1', 'Code one', 'MY-OWN-CODE');
insert into public.projects (id, key, name) values
  ('33e00000-0000-0000-0000-000000000002', 'PCC2', 'Code two');
reset role;

select matches(
  (select client_code from public.projects where id = '33e00000-0000-0000-0000-000000000001'),
  '^INT-[0-9]{4,}$', 'a new project gets a generated INT-#### code (a code sent by the app is ignored)'
);
select is(
  (select substring(b.client_code from 5)::int - substring(a.client_code from 5)::int
     from public.projects a, public.projects b
    where a.id = '33e00000-0000-0000-0000-000000000001' and b.id = '33e00000-0000-0000-0000-000000000002'),
  1, 'the next project gets the next number'
);

do $$ begin perform test_helpers.login('33000000-0000-0000-0000-000000000001'); end $$;
update public.projects set client_code = 'INT-9999' where id = '33e00000-0000-0000-0000-000000000001';
reset role;
select isnt(
  (select client_code from public.projects where id = '33e00000-0000-0000-0000-000000000001'),
  'INT-9999', 'the client code cannot be changed after it is generated'
);

select is(private.format_client_code(12345), 'INT-12345', 'numbers above 9999 keep all their digits');

select has_index('public', 'projects', 'projects_client_code_key', 'client codes are unique');

select * from finish();
rollback;
