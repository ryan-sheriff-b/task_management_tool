-- Permanent task delete (FR-ITEM-01). The task's project Lead (project admin) or a system admin may
-- delete a task; not in an archived project. Its history (item_events) and blockers are removed with
-- it (existing ON DELETE CASCADE). A full snapshot of the deleted row is kept in audit_log (NFR-06).
-- Leftover ids in daily_updates.today_item_ids are harmless: readers only show tasks that exist.

grant delete on public.work_items to authenticated;

create policy work_items_delete_lead_or_sysadmin on public.work_items
  for delete to authenticated
  using (
    private.can_manage_item(project_id, assignee_id)
    and not private.is_project_archived(project_id)
  );

create trigger work_items_audit_delete
  after delete on public.work_items
  for each row execute function private.audit_row_change();
