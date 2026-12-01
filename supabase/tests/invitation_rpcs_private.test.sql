-- pgTAP: migration 0030 – invitation RPCs are SECURITY INVOKER wrappers over private SECURITY
-- DEFINER functions; anon can reach only invitation_preview in private. Requirements: FR-TEAM-01, NFR-02.
begin;
select plan(9);

select ok(
  not (select prosecdef from pg_proc where oid = 'public.create_invitation(text, text, public.global_role, jsonb)'::regprocedure)
  and not (select prosecdef from pg_proc where oid = 'public.revoke_invitation(uuid)'::regprocedure)
  and not (select prosecdef from pg_proc where oid = 'public.invitation_preview(uuid)'::regprocedure),
  'the public invitation functions are SECURITY INVOKER wrappers'
);
select ok(
  (select prosecdef from pg_proc where oid = 'private.create_invitation(text, text, public.global_role, jsonb)'::regprocedure)
  and (select prosecdef from pg_proc where oid = 'private.revoke_invitation(uuid)'::regprocedure)
  and (select prosecdef from pg_proc where oid = 'private.invitation_preview(uuid)'::regprocedure),
  'the privileged bodies live in private'
);
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and p.proname in ('create_invitation', 'revoke_invitation', 'invitation_preview', 'resend_invitation', 'close_stale_standups')),
  0, 'no invitation or standup RPC in public runs with elevated rights'
);

select ok(
  not has_function_privilege('anon', 'public.create_invitation(text, text, public.global_role, jsonb)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.revoke_invitation(uuid)', 'EXECUTE'),
  'anon cannot create or revoke invitations'
);
select ok(
  has_function_privilege('anon', 'public.invitation_preview(uuid)', 'EXECUTE')
  and has_function_privilege('anon', 'private.invitation_preview(uuid)', 'EXECUTE'),
  'anon can still preview an invitation (login page)'
);
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and p.oid <> 'private.invitation_preview(uuid)'::regprocedure
      and has_function_privilege('anon', p.oid, 'EXECUTE')),
  0, 'anon cannot execute any other private function'
);
select ok(
  has_function_privilege('authenticated', 'private.is_sysadmin()', 'EXECUTE')
  and has_function_privilege('authenticated', 'private.can_view_project(uuid)', 'EXECUTE'),
  'signed-in users keep the private helpers RLS relies on'
);

-- The anonymous preview still works end to end through the wrapper.
insert into auth.users (id, email, aud, role, instance_id) values
  ('30000000-0000-0000-0000-0000000000a1', 'irp-sys@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
update public.profiles set name = 'Inviter Person' where id = '30000000-0000-0000-0000-0000000000a1';
insert into public.invitations (id, email, invited_by) values
  ('30b00000-0000-0000-0000-0000000000a1', 'irp-new@standuphub.test', '30000000-0000-0000-0000-0000000000a1');

set local role anon;
select is(
  (select email || ' / ' || inviter_name || ' / ' || status from public.invitation_preview('30b00000-0000-0000-0000-0000000000a1')),
  'irp-new@standuphub.test / Inviter Person / pending',
  'a signed-out visitor sees the invitation preview'
);
select throws_ok(
  $$select private.is_sysadmin()$$,
  '42501', null, 'a signed-out visitor cannot call other private functions'
);
reset role;

select * from finish();
rollback;
