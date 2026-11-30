-- Profiles: let system admins manage other people's profiles (FR-TEAM-01/02 users and roles).
-- Fixes: without this policy the Admin "change role" action matched 0 rows (RLS only allowed
-- updating your own row), so roles could never be changed and nothing reached audit_log.

create policy profiles_update_sysadmin on public.profiles
  for update to authenticated
  using (private.is_sysadmin())
  with check (private.is_sysadmin());

-- Guard (replaces the block-1 version):
--   * id and email never change through the API (email belongs to auth.users / SSO).
--   * global_role, hours_per_day and location are set by a system admin only, so a
--     developer cannot shrink their own capacity (spec 2.4: hours are configured per person).
--   * Service role / seed (auth.uid() is null) is not restricted.
create or replace function private.guard_profile_update()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    return new;
  end if;

  if new.id is distinct from old.id or new.email is distinct from old.email then
    raise exception 'id and email cannot be changed' using errcode = '42501';
  end if;

  if (new.global_role is distinct from old.global_role
      or new.hours_per_day is distinct from old.hours_per_day
      or new.location is distinct from old.location)
     and not private.is_sysadmin() then
    raise exception 'only system administrators can change role, working hours or location'
      using errcode = '42501';
  end if;

  return new;
end;
$$;
