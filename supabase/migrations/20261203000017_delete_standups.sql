-- System admins may delete standup sessions (e.g. ones started by mistake). Nobody else can:
-- project admins and the person who started a session still cannot delete it. Each delete is
-- written to audit_log by trigger (NFR-06). No table references standup_sessions, so nothing cascades.

revoke all on public.standup_sessions from anon;
grant delete on public.standup_sessions to authenticated;

create policy standup_sessions_delete_sysadmin on public.standup_sessions
  for delete to authenticated
  using (private.is_sysadmin());

create trigger standup_sessions_audit_delete
  after delete on public.standup_sessions
  for each row execute function private.audit_row_change();
