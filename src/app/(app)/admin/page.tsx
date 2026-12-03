import { getShareableOrigin } from "@/lib/site-url";
import { PagedDataTable } from "@/components/dash/paged-data-table";
import Link from "next/link";
import { format } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { ActionForm } from "@/components/action-form";
import { Avatar } from "@/components/dash/avatar";
import { DataTableCell, DataTableHead, DataTableHeader, DataTableRow } from "@/components/dash/data-table";
import { EmptyState } from "@/components/dash/empty-state";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";
import { Pill, Tag } from "@/components/dash/pill";
import { NativeSelect } from "@/components/native-select";
import { buttonVariants } from "@/components/ui/button";
import { InviteForm } from "@/components/invitations/invite-form";
import { InvitationsTable } from "@/components/invitations/invitations-table";
import { requireSysadmin } from "@/lib/auth/guards";
import { listInvitations, listInvitePickers } from "@/lib/data/invitations";
import { createClient } from "@/lib/supabase/server";
import { flatParams } from "@/components/dash/pager";
import { fetchPage } from "@/lib/data/paging";
import { listProfileNames } from "@/lib/data/items";
import { parsePageRequest } from "@/lib/domain/paging";
import { setGlobalRole, setUserArchived } from "./actions";
import { HolidaysSection } from "./holidays-section";
import { listHolidays } from "@/lib/data/holidays";
import { companyToday } from "@/lib/domain/dates";
import { ConfirmActionButton } from "@/components/confirm-action-button";
import { SubmitButton } from "@/components/submit-button";

// Admin (FR-TEAM-01 users and roles, NFR-06 audit log). People are organised by project: invite
// them here, then assign projects (Projects → Members) and tasks; the Team Board shows everyone.
// RLS: system admins see every profile; audit_log is readable by system admins only.

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AdminPage({ searchParams }: { searchParams: SearchParams }) {
  const profile = await requireSysadmin();
  const supabase = await createClient();
  const params = flatParams(await searchParams);
  const usersReq = parsePageRequest(params.usersPage, params.usersSize);
  const auditReq = parsePageRequest(params.auditPage, params.auditSize);
  const invReq = parsePageRequest(params.invPage, params.invSize);

  // Each table reads only its current page (server-side pagination, 10 rows by default).
  const [usersResult, auditResult, invitations, pickers, holidays] = await Promise.all([
    fetchPage(usersReq, (from, to) =>
      supabase.from("profiles").select("id, name, email, global_role, archived_at", { count: "exact" }).order("name").order("id").range(from, to),
    ),
    fetchPage(auditReq, (from, to) =>
      supabase
        .from("audit_log")
        .select("id, actor_id, action, entity, entity_id, at", { count: "exact" })
        .order("at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to),
    ),
    listInvitations(invReq),
    listInvitePickers(),
    listHolidays(),
  ]);

  if ("error" in usersResult || "error" in auditResult) {
    console.error("[admin] load failed", {
      usersCode: "error" in usersResult ? usersResult.error.code : undefined,
      auditCode: "error" in auditResult ? auditResult.error.code : undefined,
    });
    return (
      <Panel>
        <p className="text-sm text-ink">Could not load the admin page. Please refresh.</p>
      </Panel>
    );
  }

  const usersPage = usersResult.page;
  const auditPage = auditResult.page;
  const users = usersPage.rows;
  const audit = auditPage.rows;
  const nameOf = await listProfileNames(audit.flatMap((row) => (row.actor_id ? [row.actor_id] : [])));
  const paging = (prefix: string, page: { page: number; size: number; total: number }) => ({
    basePath: "/admin",
    params,
    prefix,
    page: page.page,
    size: page.size,
    total: page.total,
  });
  const formatAt = (at: string) => format(new TZDate(at, profile.timezone), "d MMM yyyy, HH:mm");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="System administrator"
        title="Administration"
        subtitle="Users, roles and the audit log."
      />

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Panel
          title="Projects & people"
          subtitle="Assign people to projects and choose their Leads (Members tab), and see everyone on the Team Board."
        >
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/projects" className={buttonVariants({ variant: "outline" })}>
              Open Projects
            </Link>
            <Link href="/board" className={buttonVariants({ variant: "outline" })}>
              Open Team Board
            </Link>
          </div>
        </Panel>
        <Link href="/admin/design" className="surface surface-hover flex min-h-[124px] flex-col justify-between gap-4 p-6">
          <span className="flex items-center justify-between gap-3">
            <span className="text-[15px] font-semibold tracking-[-0.01em] text-ink">Design system</span>
            <span aria-hidden="true" className="text-ink-3">→</span>
          </span>
          <span className="text-[13px] text-ink-3">Every StandupHub component with sample data, for checking the look in both themes.</span>
        </Link>
      </div>

      <Panel
        title="Invite people"
        subtitle="Invite someone by email before they have signed in. They sign in with Google, and their projects are ready. Leave projects empty to assign them later."
      >
        <InviteForm
          variant="admin"
          inviterName={profile.name}
          timeZone={profile.timezone}
          projects={pickers.projects}
        />
      </Panel>

      <Panel
        title="Invitations"
        subtitle="Pending invitations can be copied, emailed or revoked. Accepted and expired ones are kept for reference."
        padded={false}
      >
        <InvitationsTable rows={invitations.rows} paging={paging("inv", invitations)} timeZone={profile.timezone} now={new Date()} siteUrl={await getShareableOrigin()} />
      </Panel>

      <HolidaysSection holidays={holidays} today={companyToday()} />

      <Panel title="Users & roles" subtitle="System administrators can see every profile and change roles." padded={false}>
        {users.length === 0 ? (
          <div className="px-6 pb-6">
            <EmptyState title="No users yet." />
          </div>
        ) : (
          <PagedDataTable
            label="Users and roles"
            paging={paging("users", usersPage)}
            header={
              <DataTableHeader>
              <DataTableRow>
                <DataTableHead className="pl-6">Name</DataTableHead>
                <DataTableHead>Email</DataTableHead>
                <DataTableHead>Role</DataTableHead>
                <DataTableHead className="pr-6">Status</DataTableHead>
              </DataTableRow>
            </DataTableHeader>
            }
            rows={users.map((user) => (
                <DataTableRow key={user.id}>
                  <DataTableCell className="pl-6">
                    <span className="flex items-center gap-2.5 font-medium text-ink">
                      <Avatar name={user.name} size="sm" />
                      {user.name}
                      {user.archived_at ? <Pill tone="neutral">Archived</Pill> : null}
                    </span>
                  </DataTableCell>
                  <DataTableCell>{user.email}</DataTableCell>
                  <DataTableCell>
                    {user.id === profile.id ? (
                      <span className="flex items-center gap-2">
                        <Pill tone="info">System admin</Pill>
                        <span className="text-xs text-ink-3">You</span>
                      </span>
                    ) : (
                      <ActionForm
                        action={setGlobalRole}
                        label={`Role for ${user.name}`}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <input type="hidden" name="userId" value={user.id} />
                        <NativeSelect name="role" defaultValue={user.global_role} aria-label={`Role for ${user.name}`} className="w-44">
                          <option value="user">User</option>
                          <option value="system_admin">System admin</option>
                        </NativeSelect>
                        <SubmitButton variant="outline" size="sm">
                          Save
                        </SubmitButton>
                      </ActionForm>
                    )}
                  </DataTableCell>
                  <DataTableCell className="pr-6">
                    {user.id === profile.id ? (
                      <span className="text-xs text-ink-3">Active</span>
                    ) : user.archived_at ? (
                      <ConfirmActionButton
                        action={setUserArchived}
                        fields={{ userId: user.id, action: "restore" }}
                        label="Restore"
                        ariaLabel={`Restore ${user.name}`}
                        title={`Restore ${user.name}?`}
                        description="They can be assigned tasks and added to projects again. Their earlier project memberships are not restored: add them to projects from each project's Members tab."
                        confirmLabel="Restore person"
                        pendingLabel="Restoring…"
                      />
                    ) : user.global_role === "system_admin" ? (
                      <span className="text-xs text-ink-3" title="Change the role to User before archiving.">
                        Active · change role to archive
                      </span>
                    ) : (
                      <ConfirmActionButton
                        action={setUserArchived}
                        fields={{ userId: user.id, action: "archive" }}
                        label="Archive"
                        ariaLabel={`Archive ${user.name}`}
                        title={`Archive ${user.name}?`}
                        description="They are removed from every active project and their open tasks there become Unassigned. Completed tasks, history and audit records are kept. They cannot be assigned tasks or added to projects until restored."
                        confirmLabel="Archive person"
                        pendingLabel="Archiving…"
                        destructive
                      />
                    )}
                  </DataTableCell>
                </DataTableRow>
              ))}
          />
        )}
      </Panel>

      <Panel
        title="Audit log"
        subtitle={`${auditPage.total} entries, newest first. Rows are written by the database and cannot be edited.`}
        padded={false}
      >
        {audit.length === 0 ? (
          <div className="px-6 pb-6">
            <EmptyState title="No entries yet." />
          </div>
        ) : (
          <PagedDataTable
            label="Audit log"
            paging={paging("audit", auditPage)}
            header={
              <DataTableHeader>
              <DataTableRow>
                <DataTableHead className="pl-6">When</DataTableHead>
                <DataTableHead>Who</DataTableHead>
                <DataTableHead>Action</DataTableHead>
                <DataTableHead className="pr-6">Entity</DataTableHead>
              </DataTableRow>
            </DataTableHeader>
            }
            rows={audit.map((row) => (
                <DataTableRow key={row.id}>
                  <DataTableCell className="pl-6 font-mono text-xs text-ink-2">{formatAt(row.at)}</DataTableCell>
                  <DataTableCell>{row.actor_id ? (nameOf.get(row.actor_id) ?? "Unknown") : <Tag tone="muted">System</Tag>}</DataTableCell>
                  <DataTableCell>
                    <Tag tone="neutral">{row.action}</Tag>
                  </DataTableCell>
                  <DataTableCell className="pr-6 font-mono text-xs text-ink-2">
                    {row.entity}
                    {row.entity_id ? ` · ${row.entity_id}` : ""}
                  </DataTableCell>
                </DataTableRow>
              ))}
          />
        )}
      </Panel>
    </div>
  );
}
