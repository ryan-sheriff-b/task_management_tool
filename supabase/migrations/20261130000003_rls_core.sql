-- Row Level Security policies for the Block 1 tables (Phase 1). Source: PHASE1_PLAN.md section 4.2.
-- Tables covered here: profiles, stages, app_settings, projects, project_members.
-- Remaining tables get policies in later blocks; until then RLS denies all access to them.

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create policy profiles_select_visible_to_caller on public.profiles
  for select to authenticated
  using (
    private.can_view_user(id)
    or private.is_sysadmin()
    or exists (
      select 1
      from public.project_members a
      join public.project_members b on b.project_id = a.project_id
      where a.user_id = (select auth.uid())
        and b.user_id = profiles.id
    )
  );

create policy profiles_update_own_row on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Users may edit their own profile, but only a system admin may change global_role.
-- auth.uid() is null for the service role and seed scripts, which are allowed.
create or replace function private.guard_profile_update()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if new.global_role is distinct from old.global_role
     and (select auth.uid()) is not null
     and not private.is_sysadmin() then
    raise exception 'only system administrators can change a global role'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function private.guard_profile_update() from public, anon;
grant execute on function private.guard_profile_update() to authenticated, service_role;

create trigger profiles_guard_update
  before update on public.profiles
  for each row execute function private.guard_profile_update();

-- ---------------------------------------------------------------------------
-- stages, app_settings (read-only reference data)
-- ---------------------------------------------------------------------------
create policy stages_select_authenticated on public.stages
  for select to authenticated
  using (true);

create policy app_settings_select_authenticated on public.app_settings
  for select to authenticated
  using (true);

-- ---------------------------------------------------------------------------
-- projects
-- ---------------------------------------------------------------------------
create policy projects_select_members_or_sysadmin on public.projects
  for select to authenticated
  using (private.is_project_member(id) or private.is_sysadmin());

create policy projects_insert_sysadmin on public.projects
  for insert to authenticated
  with check (private.is_sysadmin());

create policy projects_update_project_admin_or_sysadmin on public.projects
  for update to authenticated
  using (private.is_project_admin(id) or private.is_sysadmin())
  with check (private.is_project_admin(id) or private.is_sysadmin());

-- ---------------------------------------------------------------------------
-- project_members
-- ---------------------------------------------------------------------------
create policy project_members_select_members_or_sysadmin on public.project_members
  for select to authenticated
  using (private.is_project_member(project_id) or private.is_sysadmin());

create policy project_members_insert_project_admin_or_sysadmin on public.project_members
  for insert to authenticated
  with check (private.is_project_admin(project_id) or private.is_sysadmin());

create policy project_members_update_project_admin_or_sysadmin on public.project_members
  for update to authenticated
  using (private.is_project_admin(project_id) or private.is_sysadmin())
  with check (private.is_project_admin(project_id) or private.is_sysadmin());

create policy project_members_delete_project_admin_or_sysadmin on public.project_members
  for delete to authenticated
  using (private.is_project_admin(project_id) or private.is_sysadmin());

-- Service role (seed/admin scripts) fires the same triggers and may call helpers.
grant execute on all functions in schema private to service_role;

-- Supabase's default privileges grant anon access to future tables in public.
-- Remove that so every later table starts closed to anon (CLAUDE.md rule).
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on functions from anon;
alter default privileges in schema public revoke all on sequences from anon;
