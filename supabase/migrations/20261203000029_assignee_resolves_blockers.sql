-- The task's assignee may resolve blockers on their own task (FR-BLK-01/02).
-- Before: only the raiser, the blocker's owner, a Lead of the task's project or a system admin
-- could resolve, so the assignee – usually the one who knows the task is unblocked – could not
-- close a blocker someone else raised. The app mirror is canResolveBlocker (src/lib/data/viewer.ts),
-- which also decides who sees the Resolve button. Raising blockers is unchanged (anyone who can
-- see the task). create or replace keeps the existing grants.

create or replace function private.can_manage_blocker(p_work_item_id uuid, p_raised_by uuid, p_owner_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    p_raised_by = (select auth.uid())
    or p_owner_id = (select auth.uid())
    or exists (
      select 1 from public.work_items w
      where w.id = p_work_item_id
        and (
          w.assignee_id = (select auth.uid())
          or private.can_manage_item(w.project_id, w.assignee_id)
        )
    ),
    false
  );
$$;
