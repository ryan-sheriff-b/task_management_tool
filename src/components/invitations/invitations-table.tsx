import { format } from "date-fns";
import { PagedDataTable, type TablePaging } from "@/components/dash/paged-data-table";
import { TZDate } from "@date-fns/tz";
import { ActionForm } from "@/components/action-form";
import { CopyLinkButton } from "@/components/invitations/copy-link-button";
import { EmptyState } from "@/components/dash/empty-state";
import { Chip, Pill, Tag, type Tone } from "@/components/dash/pill";
import { DataTableCell, DataTableHead, DataTableHeader, DataTableRow } from "@/components/dash/data-table";
import { buttonVariants } from "@/components/ui/button";
import type { InvitationListRow } from "@/lib/data/invitations";
import {
  formatInviteExpiry,
  invitationStatus,
  inviteMailto,
  inviteUrl,
  type InvitationStatus,
} from "@/lib/domain/invitations";
import { revokeInvitation } from "@/app/(app)/admin/invitations-actions";
import { SubmitButton } from "@/components/submit-button";

const STATUS: Record<InvitationStatus, { label: string; tone: Tone }> = {
  pending: { label: "Pending", tone: "info" },
  accepted: { label: "Accepted", tone: "good" },
  expired: { label: "Expired", tone: "muted" },
  revoked: { label: "Revoked", tone: "muted" },
};

const ROLE_LABEL = { admin: "Lead", member: "Member" } as const;

/** Invitations the caller can see. Pending rows offer Copy link, Email and Revoke. */
export function InvitationsTable({
  rows,
  timeZone,
  now,
  siteUrl,
  paging,
}: {
  /** The current page of invitations. */
  rows: InvitationListRow[];
  timeZone: string;
  now: Date;
  siteUrl: string;
  paging: TablePaging;
}) {
  if (rows.length === 0) {
    return <EmptyState title="No invitations yet." body="Invitations you send appear here until they are used." />;
  }

  const formatDay = (iso: string) => format(new TZDate(iso, timeZone), "d MMM yyyy");

  return (
    <PagedDataTable
      label="Invitations"
      paging={paging}
      header={
        <DataTableHeader>
        <DataTableRow>
          <DataTableHead className="pl-6">Email</DataTableHead>
          <DataTableHead>Invited by</DataTableHead>
          <DataTableHead>Projects</DataTableHead>
          <DataTableHead>Status</DataTableHead>
          <DataTableHead>Dates</DataTableHead>
          <DataTableHead className="pr-6">Actions</DataTableHead>
        </DataTableRow>
      </DataTableHeader>
      }
      rows={rows.map((row) => {
          const status = invitationStatus(row, now);
          const pending = status === "pending";
          const url = inviteUrl(siteUrl, row.id);
          const statusView = STATUS[status];
          const dateLine = pending
            ? `Expires ${formatDay(row.expiresAt)}`
            : status === "accepted" && row.acceptedAt
              ? `Accepted ${formatDay(row.acceptedAt)}`
              : `Sent ${formatDay(row.createdAt)}`;

          return (
            <DataTableRow key={row.id}>
              <DataTableCell className="pl-6">
                <span className="flex flex-col gap-1">
                  <span className="font-medium text-ink">{row.email}</span>
                  <span className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
                    {row.name ?? "No name given"}
                    {row.globalRole === "system_admin" ? <Tag tone="info">System admin</Tag> : null}
                  </span>
                </span>
              </DataTableCell>
              <DataTableCell>{row.invitedByName}</DataTableCell>
              <DataTableCell>
                {row.projects.length === 0 ? (
                  <span className="text-xs text-ink-3">No project yet</span>
                ) : (
                  <span className="flex flex-wrap gap-1.5">
                    {row.projects.map((project) => (
                      <Chip key={project.key} title={`${project.name}, ${ROLE_LABEL[project.role]}`}>
                        {project.key} · {ROLE_LABEL[project.role]}
                      </Chip>
                    ))}
                  </span>
                )}
              </DataTableCell>
              <DataTableCell>
                <Pill tone={statusView.tone}>{statusView.label}</Pill>
              </DataTableCell>
              <DataTableCell className="text-xs text-ink-2">{dateLine}</DataTableCell>
              <DataTableCell className="pr-6">
                {pending ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <CopyLinkButton url={url} size="sm" />
                    <a
                      href={inviteMailto({
                        email: row.email,
                        name: row.name,
                        inviterName: row.invitedByName,
                        url,
                        expiresLabel: formatInviteExpiry(row.expiresAt, timeZone),
                      })}
                      className={buttonVariants({ variant: "outline", size: "sm" })}
                    >
                      Email
                    </a>
                    <ActionForm action={revokeInvitation} label={`Revoke invitation for ${row.email}`}>
                      <input type="hidden" name="id" value={row.id} />
                      <SubmitButton variant="ghost" size="sm" className="text-ink-2">
                        Revoke
                      </SubmitButton>
                    </ActionForm>
                  </div>
                ) : (
                  <span className="text-xs text-ink-3">No project yet</span>
                )}
              </DataTableCell>
            </DataTableRow>
          );
        })}
    />
  );
}
