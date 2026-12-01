-- Leave is logged by each person on My Day (FR-TEAM-03; NFR-07: no reason is recorded).
-- The project-level "Leave & non-project time" tab was removed (2 Dec 2026). People may now
-- record, change and remove their OWN leave; project admins ("leads", migration 0011) and system
-- admins keep the ability to manage leave for the people on their projects. Reads are unchanged.
-- Project standup time / timebox / time zone stay on projects with their defaults (10:00, 15 min,
-- Asia/Kolkata); they are no longer edited in the UI.

drop policy leave_insert_lead_pm_or_sysadmin on public.leave;
drop policy leave_update_lead_pm_or_sysadmin on public.leave;
drop policy leave_delete_lead_pm_or_sysadmin on public.leave;

create policy leave_insert_self_lead_pm_or_sysadmin on public.leave
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    or private.is_team_lead_of(user_id) or private.is_pm_of_user(user_id) or private.is_sysadmin()
  );

create policy leave_update_self_lead_pm_or_sysadmin on public.leave
  for update to authenticated
  using (
    user_id = (select auth.uid())
    or private.is_team_lead_of(user_id) or private.is_pm_of_user(user_id) or private.is_sysadmin()
  )
  with check (
    user_id = (select auth.uid())
    or private.is_team_lead_of(user_id) or private.is_pm_of_user(user_id) or private.is_sysadmin()
  );

create policy leave_delete_self_lead_pm_or_sysadmin on public.leave
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    or private.is_team_lead_of(user_id) or private.is_pm_of_user(user_id) or private.is_sysadmin()
  );
