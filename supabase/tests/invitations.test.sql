-- pgTAP tests for invitations: the create and revoke RPCs, who may invite whom, the anonymous
-- preview, the sign-up hook, applying an invitation at sign-up or to an existing account, and the
-- write guards on the tables. Run with `supabase test db`.

begin;
select plan(45);

-- ---------------------------------------------------------------------------
-- Test helper: act as a signed-in user. Call only while the role is postgres (after `reset role`).
-- Created inside this transaction, so the rollback at the end removes it.
-- ---------------------------------------------------------------------------
create schema test_helpers;
create function test_helpers.login(p_uid uuid)
returns void
language plpgsql
as $$
begin
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text,
    true
  );
  perform set_config('role', 'authenticated', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Fixtures (as postgres, which bypasses RLS)
--   sys       system admin
--   pm        admin of P1
--   lead      admin of P1 and lead of team T
--   dev       member of P1
--   stranger  no projects
-- Two projects: P1 (pm, lead admin) and P2 (nobody but sys administers it).
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, aud, role, instance_id) values
  ('30000000-0000-0000-0000-000000000001', 'sys@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('30000000-0000-0000-0000-000000000002', 'pm@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('30000000-0000-0000-0000-000000000003', 'lead@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('30000000-0000-0000-0000-000000000004', 'dev@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('30000000-0000-0000-0000-000000000005', 'stranger@standuphub.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

update public.profiles set global_role = 'system_admin' where id = '30000000-0000-0000-0000-000000000001';

insert into public.projects (id, key, name, client_code) values
  ('31000000-0000-0000-0000-000000000001', 'INV1', 'Invite one', 'C-801'),
  ('31000000-0000-0000-0000-000000000002', 'INV2', 'Invite two', 'C-802');

insert into public.project_members (project_id, user_id, project_role) values
  ('31000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'admin'),
  ('31000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003', 'admin'),
  ('31000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000004', 'member');

insert into public.teams (id, name) values ('32000000-0000-0000-0000-000000000001', 'Invite team');
insert into public.team_leads (team_id, user_id) values
  ('32000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003');

-- ---------------------------------------------------------------------------
-- System admin: create with a role, projects and a team
-- ---------------------------------------------------------------------------
reset role;
do $$ begin perform test_helpers.login('30000000-0000-0000-0000-000000000001'); end $$;

select isnt(
  public.create_invitation(
    '  Newcomer@Example.COM ',
    'Nina Newcomer',
    'system_admin',
    '[{"project_id": "31000000-0000-0000-0000-000000000001", "project_role": "admin"},
      {"project_id": "31000000-0000-0000-0000-000000000002", "project_role": "member"}]'::jsonb,
    '32000000-0000-0000-0000-000000000001',
    '30000000-0000-0000-0000-000000000003'
  ),
  null::uuid,
  'a system admin can invite someone with a global role, projects and a team'
);

select isnt(
  public.create_invitation(
    'contractor@freelance.example', 'Casey Contractor', 'user',
    '[{"project_id": "31000000-0000-0000-0000-000000000001", "project_role": "member"}]'::jsonb,
    null, null
  ),
  null::uuid,
  'a system admin can invite an address outside the company domains'
);

reset role;

select is(
  (select count(*)::int from public.invitations where email = 'newcomer@example.com'),
  1,
  'the address is stored trimmed and in lower case'
);
select is(
  (select count(*)::int
     from public.invitation_projects ip
     join public.invitations i on i.id = ip.invitation_id
    where i.email = 'newcomer@example.com'),
  2,
  'each project gets its own invitation row'
);
select ok(
  exists (
    select 1
    from public.invitation_projects ip
    join public.invitations i on i.id = ip.invitation_id
    where i.email = 'newcomer@example.com'
      and ip.project_id = '31000000-0000-0000-0000-000000000001'
      and ip.project_role = 'admin'
  ),
  'the project role is stored per project'
);
select ok(
  exists (
    select 1 from public.invitations
    where email = 'newcomer@example.com'
      and global_role = 'system_admin'
      and team_id = '32000000-0000-0000-0000-000000000001'
      and lead_id = '30000000-0000-0000-0000-000000000003'
      and invited_by = '30000000-0000-0000-0000-000000000001'
  ),
  'the global role, team, lead and inviter are stored'
);
select ok(
  exists (
    select 1 from public.audit_log
    where action = 'invite_create'
      and entity = 'invitations'
      and actor_id = '30000000-0000-0000-0000-000000000001'
      and entity_id = (select id::text from public.invitations where email = 'newcomer@example.com')
  ),
  'creating an invitation is written to audit_log'
);

-- ---------------------------------------------------------------------------
-- Project admin (pm): own project only, user role only
-- ---------------------------------------------------------------------------
reset role;
do $$ begin perform test_helpers.login('30000000-0000-0000-0000-000000000002'); end $$;

select isnt(
  public.create_invitation(
    'pm-invitee@standuphub.test', null, 'user',
    '[{"project_id": "31000000-0000-0000-0000-000000000001", "project_role": "member"}]'::jsonb,
    null, null
  ),
  null::uuid,
  'a project admin can invite someone to their own project with the user role'
);

select throws_ok(
  $$select public.create_invitation(
      'p2-invitee@standuphub.test', null, 'user',
      '[{"project_id": "31000000-0000-0000-0000-000000000002", "project_role": "member"}]'::jsonb,
      null, null)$$,
  '42501',
  'You do not have permission to invite to one of these projects.',
  'a project admin cannot invite to a project they do not administer'
);

select throws_ok(
  $$select public.create_invitation(
      'pm-invitee2@standuphub.test', null, 'system_admin',
      '[{"project_id": "31000000-0000-0000-0000-000000000001", "project_role": "member"}]'::jsonb,
      null, null)$$,
  '42501',
  'Only system administrators can grant the system admin role.',
  'a project admin cannot make someone a system admin'
);

select throws_ok(
  $$select public.create_invitation(
      'pm-invitee@standuphub.test', null, 'user',
      '[{"project_id": "31000000-0000-0000-0000-000000000001", "project_role": "member"}]'::jsonb,
      null, null)$$,
  '23505',
  'An invitation for this email is already pending',
  'a second pending invitation for the same address is refused'
);

select is(
  (select count(*)::int from public.invitations),
  1,
  'an inviter sees only the invitations they sent'
);

reset role;
select throws_ok(
  $$select public.create_invitation(
      'outsider@gmail.com', null, 'user',
      '[{"project_id": "31000000-0000-0000-0000-000000000001", "project_role": "member"}]'::jsonb,
      null, null)$$,
  '42501', null,
  'a PM cannot invite an address outside the company domain (only system admins can)'
);

do $$ begin perform set_config('test.pm_invite', (select id::text from public.invitations where email = 'pm-invitee@standuphub.test'), true); end $$;

-- ---------------------------------------------------------------------------
-- Developer: cannot invite at all
-- ---------------------------------------------------------------------------
reset role;
do $$ begin perform test_helpers.login('30000000-0000-0000-0000-000000000004'); end $$;

select throws_ok(
  $$select public.create_invitation(
      'dev-invitee@standuphub.test', null, 'user',
      '[{"project_id": "31000000-0000-0000-0000-000000000001", "project_role": "member"}]'::jsonb,
      null, null)$$,
  '42501',
  'You do not have permission to invite to one of these projects.',
  'a developer cannot invite anyone'
);

-- ---------------------------------------------------------------------------
-- Teams: only system admins and leads of the team may add people to it
-- ---------------------------------------------------------------------------
reset role;
do $$ begin perform test_helpers.login('30000000-0000-0000-0000-000000000002'); end $$;

select throws_ok(
  $$select public.create_invitation(
      'team-refused@standuphub.test', null, 'user',
      '[{"project_id": "31000000-0000-0000-0000-000000000001", "project_role": "member"}]'::jsonb,
      '32000000-0000-0000-0000-000000000001', null)$$,
  '42501',
  'Only system administrators or leads of that team can add people to it.',
  'a project admin who does not lead the team cannot add people to it'
);

reset role;
do $$ begin perform test_helpers.login('30000000-0000-0000-0000-000000000003'); end $$;

select isnt(
  public.create_invitation(
    'team-invitee@standuphub.test', null, 'user',
    '[{"project_id": "31000000-0000-0000-0000-000000000001", "project_role": "member"}]'::jsonb,
    '32000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003'
  ),
  null::uuid,
  'a team lead who administers the project can add people to their team'
);

select throws_ok(
  $$select public.create_invitation(
      'lead-mismatch@standuphub.test', null, 'user',
      '[{"project_id": "31000000-0000-0000-0000-000000000001", "project_role": "member"}]'::jsonb,
      '32000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000004')$$,
  '23514',
  'That lead is not a lead of the selected team.',
  'the lead must be a lead of the selected team'
);

-- ---------------------------------------------------------------------------
-- Revoke and the anonymous preview
-- ---------------------------------------------------------------------------
reset role;
do $$ begin perform test_helpers.login('30000000-0000-0000-0000-000000000002'); end $$;

select lives_ok(
  $$select public.revoke_invitation(current_setting('test.pm_invite')::uuid)$$,
  'the inviter can revoke a pending invitation'
);

select throws_ok(
  $$select public.revoke_invitation(current_setting('test.pm_invite')::uuid)$$,
  '22023',
  'Only pending invitations can be revoked.',
  'a revoked invitation cannot be revoked again'
);

reset role;
do $$ begin perform set_config('test.contractor', (select id::text from public.invitations where email = 'contractor@freelance.example'), true); end $$;
do $$ begin perform set_config('test.newcomer', (select id::text from public.invitations where email = 'newcomer@example.com'), true); end $$;

set local role anon;

select is(
  (select status from public.invitation_preview(current_setting('test.pm_invite')::uuid)),
  'revoked',
  'an anonymous visitor sees that a revoked invitation was withdrawn'
);
select is(
  (select count(*) from public.invitation_preview('00000000-0000-0000-0000-00000000dead'::uuid)),
  0::bigint,
  'an unknown invitation id previews as no rows'
);
select is(
  (select status from public.invitation_preview(current_setting('test.contractor')::uuid)),
  'pending',
  'an anonymous visitor sees a pending invitation'
);
select is(
  (select inviter_name from public.invitation_preview(current_setting('test.contractor')::uuid)),
  'sys',
  'the preview names the person who invited them'
);
select throws_ok(
  $$select count(*) from public.invitations$$,
  '42501',
  null,
  'anonymous visitors cannot read the invitations table'
);

reset role;

-- ---------------------------------------------------------------------------
-- Sign-up hook: an invited address is admitted, an uninvited one is still refused
-- ---------------------------------------------------------------------------
select is(
  public.hook_before_user_created(jsonb_build_object('user', jsonb_build_object('email', 'contractor@freelance.example'))),
  '{}'::jsonb,
  'the sign-up hook admits an invited address outside the company domains'
);
select is(
  (public.hook_before_user_created(jsonb_build_object('user', jsonb_build_object('email', 'nobody@freelance.example'))) -> 'error' ->> 'http_code'),
  '403',
  'the sign-up hook still refuses an address that nobody invited'
);
select is(
  public.hook_before_user_created(jsonb_build_object('user', jsonb_build_object('email', 'dev@standuphub.test'))),
  '{}'::jsonb,
  'the sign-up hook still admits the company domain'
);

-- ---------------------------------------------------------------------------
-- An invitation for an existing account is applied at once
-- ---------------------------------------------------------------------------
reset role;
do $$ begin perform test_helpers.login('30000000-0000-0000-0000-000000000001'); end $$;
do $$
begin
  perform set_config(
    'test.existing',
    public.create_invitation(
      'dev@standuphub.test', 'Dev Developer', 'user',
      '[{"project_id": "31000000-0000-0000-0000-000000000002", "project_role": "admin"}]'::jsonb,
      null, null
    )::text,
    true
  );
end $$;
do $$ begin perform public.create_invitation(
  'pm@standuphub.test', null, 'user',
  '[{"project_id": "31000000-0000-0000-0000-000000000001", "project_role": "member"}]'::jsonb,
  null, null
); end $$;

reset role;

select ok(
  (select accepted_at is not null from public.invitations where id = current_setting('test.existing')::uuid),
  'an invitation for an existing account is accepted at once'
);
select ok(
  exists (
    select 1 from public.project_members
    where project_id = '31000000-0000-0000-0000-000000000002'
      and user_id = '30000000-0000-0000-0000-000000000004'
      and project_role = 'admin'
  ),
  'inviting an existing user adds the project membership immediately'
);
select is(
  (select name from public.profiles where id = '30000000-0000-0000-0000-000000000004'),
  'Dev Developer',
  'an existing account still named after its email takes the invited name'
);
select ok(
  exists (
    select 1 from public.project_members
    where project_id = '31000000-0000-0000-0000-000000000001'
      and user_id = '30000000-0000-0000-0000-000000000002'
      and project_role = 'admin'
  ),
  'inviting an existing admin as a member does not downgrade them'
);

-- ---------------------------------------------------------------------------
-- Sign-up: the pending invitation is applied (profile, memberships, team, role, accepted)
-- ---------------------------------------------------------------------------
do $$ begin perform set_config('request.jwt.claims', '', true); end $$;

insert into auth.users (id, email, aud, role, instance_id) values
  ('30000000-0000-0000-0000-000000000006', 'newcomer@example.com', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

select is(
  (select name from public.profiles where id = '30000000-0000-0000-0000-000000000006'),
  'Nina Newcomer',
  'sign-up takes the invited name over the email-derived name'
);
select is(
  (select global_role::text from public.profiles where id = '30000000-0000-0000-0000-000000000006'),
  'system_admin',
  'sign-up applies the invited global role'
);
select is(
  (select count(*)::int from public.project_members where user_id = '30000000-0000-0000-0000-000000000006'),
  2,
  'sign-up adds the invited project memberships'
);
select is(
  (select project_role::text from public.project_members
    where user_id = '30000000-0000-0000-0000-000000000006'
      and project_id = '31000000-0000-0000-0000-000000000001'),
  'admin',
  'sign-up keeps the invited project role'
);
select ok(
  exists (
    select 1 from public.team_members
    where team_id = '32000000-0000-0000-0000-000000000001'
      and user_id = '30000000-0000-0000-0000-000000000006'
      and lead_id = '30000000-0000-0000-0000-000000000003'
  ),
  'sign-up adds the invited team membership with its lead'
);
select ok(
  exists (
    select 1 from public.invitations
    where id = current_setting('test.newcomer')::uuid
      and accepted_at is not null
      and accepted_user_id = '30000000-0000-0000-0000-000000000006'
  ),
  'the invitation is marked accepted by the new user'
);
select ok(
  exists (
    select 1 from public.audit_log
    where action = 'invite_accept'
      and entity_id = current_setting('test.newcomer')
      and actor_id = '30000000-0000-0000-0000-000000000006'
  ),
  'accepting an invitation at sign-up is written to audit_log'
);

-- ---------------------------------------------------------------------------
-- Expired invitations are not applied at sign-up, and do not block a new invitation
-- ---------------------------------------------------------------------------
reset role;
do $$ begin perform test_helpers.login('30000000-0000-0000-0000-000000000001'); end $$;
do $$
begin
  perform public.create_invitation(
    'late@example.com', null, 'user',
    '[{"project_id": "31000000-0000-0000-0000-000000000001", "project_role": "member"}]'::jsonb,
    null, null
  );
end $$;

reset role;
do $$ begin perform set_config('test.late', (select id::text from public.invitations where email = 'late@example.com'), true); end $$;
update public.invitations set expires_at = now() - interval '1 day' where email = 'late@example.com';

do $$ begin perform set_config('request.jwt.claims', '', true); end $$;
insert into auth.users (id, email, aud, role, instance_id) values
  ('30000000-0000-0000-0000-000000000007', 'late@example.com', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

reset role;
select is(
  (select count(*)::int from public.project_members where user_id = '30000000-0000-0000-0000-000000000007'),
  0,
  'an expired invitation is not applied at sign-up'
);
select is(
  (select status from public.invitation_preview(current_setting('test.late')::uuid)),
  'expired',
  'an expired invitation previews as expired'
);

reset role;
do $$ begin perform test_helpers.login('30000000-0000-0000-0000-000000000001'); end $$;
select isnt(
  public.create_invitation(
    'late@example.com', null, 'user',
    '[{"project_id": "31000000-0000-0000-0000-000000000001", "project_role": "member"}]'::jsonb,
    null, null
  ),
  null::uuid,
  'an expired invitation does not block a new one for the same address'
);

reset role;
select is(
  (select status from public.invitation_preview(current_setting('test.late')::uuid)),
  'revoked',
  'the superseded expired invitation is closed'
);

-- ---------------------------------------------------------------------------
-- Writes go through the RPCs only: even a system admin cannot write the tables directly
-- ---------------------------------------------------------------------------
reset role;
do $$ begin perform test_helpers.login('30000000-0000-0000-0000-000000000001'); end $$;

select throws_ok(
  $$insert into public.invitations (email, invited_by)
    values ('direct@example.com', '30000000-0000-0000-0000-000000000001')$$,
  '42501',
  null,
  'an authenticated user cannot insert an invitation directly'
);
select throws_ok(
  $$update public.invitations set name = 'Changed' where email = 'newcomer@example.com'$$,
  '42501',
  null,
  'an authenticated user cannot update an invitation directly'
);
select throws_ok(
  $$delete from public.invitations$$,
  '42501',
  null,
  'an authenticated user cannot delete an invitation directly'
);

reset role;

select * from finish();
rollback;
