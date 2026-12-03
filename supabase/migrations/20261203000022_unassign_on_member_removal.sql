-- Removing someone from a project unassigns their open tasks there (FR-TEAM-02, FR-ITEM-02).
-- Before this, the tasks stayed assigned to a person who could no longer see them, and their
-- hours still counted toward that person's planned load.
--
-- * Only open tasks (status <> 'done') are unassigned; completed tasks keep their assignee so the
--   history and done counts stay true.
-- * The function runs as the caller (SECURITY INVOKER). Only project admins and system admins may
--   delete project_members rows (RLS), and both may manage every item of that project (0020), so
--   RLS and the work_items guard allow the update. The history trigger writes one
--   assignee_changed event per task with the caller as actor (FR-HIST-04).
-- * Cascaded deletes (e.g. an auth user removed by the service role) run without a JWT and are
--   not restricted by the guard.

create or replace function private.unassign_on_member_removal()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.work_items w
     set assignee_id = null
   where w.project_id = old.project_id
     and w.assignee_id = old.user_id
     and w.status <> 'done'::public.item_status;
  return old;
end;
$$;

revoke execute on function private.unassign_on_member_removal() from public, anon;

create trigger project_members_unassign_open_items
  after delete on public.project_members
  for each row execute function private.unassign_on_member_removal();
