-- Item edit/manage rights are scoped to the item's own project (FR-ITEM-02, FR-TEAM-02, NFR-02).
--
-- Since 0011, private.is_team_lead_of(uid) means "the caller is admin of ANY project uid is in".
-- can_edit_item / can_manage_item accepted is_project_member(p) AND is_team_lead_of(assignee), so a
-- plain member of project A who is Lead of project B could rename, reassign and change the phase,
-- status and hours of A's items whose assignee is also in B. "Lead" = project admin of the item's
-- project, which is_project_admin(p) already covers, so the cross-project clause is dropped.
--
-- People-level rules (viewing a person, managing their leave) keep using is_team_lead_of: those are
-- about the person, not about another project's items. The app mirrors are canEditItem /
-- canManageItem in src/lib/data/viewer.ts and already use this narrower rule.
-- create or replace keeps the existing grants (authenticated, service_role; none for anon).

create or replace function private.can_edit_item(p_project_id uuid, p_assignee_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    p_assignee_id = (select auth.uid())
    or private.is_project_admin(p_project_id)
    or private.is_sysadmin(),
    false
  );
$$;

create or replace function private.can_manage_item(p_project_id uuid, p_assignee_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    private.is_sysadmin()
    or private.is_project_admin(p_project_id),
    false
  );
$$;
