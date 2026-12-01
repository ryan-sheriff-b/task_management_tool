-- Invitation RPCs follow the project rule for privileged functions (FR-TEAM-01, NFR-02):
-- SECURITY DEFINER code lives in the `private` schema (not exposed by the API) and the API calls
-- a SECURITY INVOKER wrapper of the same name and arguments in `public`. Behaviour, arguments,
-- results, error messages and who may call what are unchanged; the app and tests call the same
-- public names. resend_invitation (0025/0027) and close_stale_standups (0027) already follow it.
--
-- invitation_preview stays callable by signed-out visitors (the login page shows the invitation).
-- Its wrapper runs as `anon`, so anon needs USAGE on schema private. To keep that from exposing
-- anything else, every other private function that anon could execute (mostly through the default
-- PUBLIC grant) loses that right here; authenticated and service_role keep exactly what they had.

-- 1. Move the privileged bodies (ALTER ... SET SCHEMA keeps body, owner, settings and grants).
alter function public.create_invitation(text, text, public.global_role, jsonb) set schema private;
alter function public.revoke_invitation(uuid) set schema private;
alter function public.invitation_preview(uuid) set schema private;

-- 2. Thin wrappers in public, same signatures, no extra rights.
create function public.create_invitation(
  p_email text,
  p_name text,
  p_global_role public.global_role,
  p_projects jsonb
)
returns uuid
language sql security invoker set search_path = ''
as $$
  select private.create_invitation(p_email, p_name, p_global_role, p_projects);
$$;

create function public.revoke_invitation(p_id uuid)
returns void
language sql security invoker set search_path = ''
as $$
  select private.revoke_invitation(p_id);
$$;

create function public.invitation_preview(p_id uuid)
returns table (email text, inviter_name text, status text, expires_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select p.email, p.inviter_name, p.status, p.expires_at from private.invitation_preview(p_id) p;
$$;

revoke execute on function public.create_invitation(text, text, public.global_role, jsonb) from public, anon;
grant execute on function public.create_invitation(text, text, public.global_role, jsonb) to authenticated;
revoke execute on function public.revoke_invitation(uuid) from public, anon;
grant execute on function public.revoke_invitation(uuid) to authenticated;
revoke execute on function public.invitation_preview(uuid) from public;
grant execute on function public.invitation_preview(uuid) to anon, authenticated;

-- 3. anon: only invitation_preview in private.
do $$
declare
  f record;
begin
  for f in
    select p.oid, p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and p.oid <> 'private.invitation_preview(uuid)'::regprocedure
      and has_function_privilege('anon', p.oid, 'EXECUTE')
  loop
    -- Keep signed-in users' and the service role's current access explicit before removing PUBLIC.
    if has_function_privilege('authenticated', f.oid, 'EXECUTE') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
    if has_function_privilege('service_role', f.oid, 'EXECUTE') then
      execute format('grant execute on function %s to service_role', f.sig);
    end if;
    execute format('revoke execute on function %s from public, anon', f.sig);
  end loop;
end;
$$;

revoke execute on function private.create_invitation(text, text, public.global_role, jsonb) from public, anon;
grant execute on function private.create_invitation(text, text, public.global_role, jsonb) to authenticated;
revoke execute on function private.revoke_invitation(uuid) from public, anon;
grant execute on function private.revoke_invitation(uuid) to authenticated;
revoke execute on function private.invitation_preview(uuid) from public;
grant execute on function private.invitation_preview(uuid) to anon, authenticated;

grant usage on schema private to anon;
