-- Indexes for server-side pagination (newest-first pages with an exact count).
-- Admin audit log and invitations are read newest first; a project's completed tasks are read by
-- most recently completed. No policy or data changes.

create index if not exists audit_log_at_id_idx on public.audit_log (at desc, id desc);
create index if not exists invitations_created_at_idx on public.invitations (created_at desc, id);
create index if not exists work_items_project_done_idx on public.work_items (project_id, closed_at desc)
  where status = 'done';
