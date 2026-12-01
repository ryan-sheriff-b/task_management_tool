-- pgTAP: migration 0018 – indexes used by server-side pagination exist.
begin;
select plan(3);
select has_index('public', 'audit_log', 'audit_log_at_id_idx', 'audit log has a newest-first index');
select has_index('public', 'invitations', 'invitations_created_at_idx', 'invitations have a newest-first index');
select has_index('public', 'work_items', 'work_items_project_done_idx', 'completed items per project have an index');
select * from finish();
rollback;
