import { format, parseISO } from "date-fns";
import { PagedDataTable } from "@/components/dash/paged-data-table";
import { slicePage, type PageRequest } from "@/lib/domain/paging";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { InviteForm } from "@/components/invitations/invite-form";
import { NativeSelect } from "@/components/native-select";
import { Avatar } from "@/components/dash/avatar";
import { DefinitionList } from "@/components/dash/definition-list";
import { EmptyState } from "@/components/dash/empty-state";
import { Panel } from "@/components/dash/panel";
import { Pill } from "@/components/dash/pill";
import { DataTableCell, DataTableHead, DataTableHeader, DataTableRow } from "@/components/dash/data-table";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PROJECT_DESCRIPTION_MAX } from "@/lib/validation/setup";
import type { ProjectDetail, ProjectMember } from "@/lib/data/projects";
import { RemoveMemberButton } from "./remove-member-button";
import {
  addProjectMember,
  updateProjectMemberRole,
  updateProjectSettings,
} from "../actions";
import { SubmitButton } from "@/components/submit-button";

// Sections of the project screen (S4). Edit controls render only for project admins and
// system admins; RLS refuses the same writes for everyone else.

export function formatDay(date: string): string {
  return format(parseISO(date), "EEE d MMM yyyy");
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
export function SettingsSection({ project, canEdit }: { project: ProjectDetail; canEdit: boolean }) {
  return (
    <Panel
      title="Settings"
      subtitle={canEdit ? "Client code, default estimate and staleness rule" : "Read-only for members"}
    >
      {canEdit ? (
        <ActionForm
          action={updateProjectSettings}
          label="Project settings"
          className="grid grid-cols-2 items-end gap-3 md:grid-cols-4"
        >
          <input type="hidden" name="projectId" value={project.id} />
          <Field label="Name" className="col-span-2 md:col-span-1">
            <Input name="name" defaultValue={project.name} required maxLength={120} />
          </Field>
          <Field label="Client code">
            <Input value={project.clientCode} readOnly disabled aria-readonly="true" className="font-mono" />
            <span className="text-[11px] font-normal text-ink-3">Generated automatically; cannot be changed.</span>
          </Field>
          <Field label="Default estimate (h)">
            <Input name="defaultEstimateH" type="number" min="0.25" step="0.25" defaultValue={project.defaultEstimateH} required />
          </Field>
          <Field label="Stale after (working days)">
            <Input name="staleDays" type="number" min="1" max="60" step="1" defaultValue={project.staleDays} required />
          </Field>
          <Field label="RL Project ID (optional)">
            <Input
              name="rocketlaneProjectId"
              defaultValue={project.rocketlaneProjectId ?? ""}
              maxLength={50}
              pattern="[A-Za-z0-9_\-]{1,50}"
              title="Letters, digits, - or _ (up to 50)"
              placeholder="e.g. 102345"
              autoComplete="off"
              className="font-mono"
            />
          </Field>
          <Field label="Description (optional)" className="col-span-full">
            <Textarea
              name="description"
              defaultValue={project.description ?? ""}
              maxLength={PROJECT_DESCRIPTION_MAX}
              rows={4}
              placeholder="Goal, scope, key contacts…"
              className="text-[13px] leading-relaxed"
            />
          </Field>
          <SubmitButton className="col-span-2 md:col-span-1">
            Save settings
          </SubmitButton>
        </ActionForm>
      ) : (
        <DefinitionList
          items={[
            { label: "Client code", value: project.clientCode },
            { label: "Default estimate", value: `${project.defaultEstimateH} h` },
            { label: "Stale after", value: `${project.staleDays} working days` },
            { label: "RL Project ID", value: project.rocketlaneProjectId ?? "–" },
            { label: "Description", value: project.description ?? "–" },
          ]}
        />
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------
export function MembersSection({
  projectId,
  projectKey,
  members,
  openTasks,
  directory,
  canEdit,
  currentUserId,
  isSysadmin = false,
  inviterName,
  timeZone,
  membersPage,
  basePath,
  params,
}: {
  projectId: string;
  projectKey: string;
  members: ProjectMember[];
  /** Open tasks per member in this project (loaded for editors only; used by the remove dialog). */
  openTasks: Map<string, number>;
  directory: { id: string; name: string; email: string }[];
  canEdit: boolean;
  currentUserId: string;
  /** System admins keep full rights anyway, so they may change or remove their own membership. */
  isSysadmin?: boolean;
  inviterName: string;
  timeZone: string;
  membersPage: PageRequest;
  basePath: string;
  params: Record<string, string>;
}) {
  const memberIds = new Set(members.map((m) => m.userId));
  // Members are loaded for every tab (counts, forms); the table renders one page of them.
  const page = slicePage(members, membersPage);
  const candidates = directory.filter((person) => !memberIds.has(person.id));

  return (
    <Panel
      title="Members"
      subtitle="People who can see this project. Leads manage settings and members. Planned work comes from the tasks assigned to each person."
      padded={false}
    >
      {members.length === 0 ? (
        <div className="px-6 pb-6">
          <EmptyState title="No members yet." />
        </div>
      ) : (
        <PagedDataTable
          label="Project members"
          paging={{ basePath, params, prefix: "members", page: page.page, size: page.size, total: page.total }}
          header={
            <DataTableHeader>
            <DataTableRow>
              <DataTableHead className="pl-6">Name</DataTableHead>
              <DataTableHead>Email</DataTableHead>
              <DataTableHead>Role</DataTableHead>
              {canEdit ? <DataTableHead className="pr-6">Actions</DataTableHead> : null}
            </DataTableRow>
          </DataTableHeader>
          }
          rows={page.rows.map((member) => {
              // Only ordinary project admins are stopped from changing their own row (no self lock-out).
              const isSelf = member.userId === currentUserId && !isSysadmin;
              return (
                <DataTableRow key={member.userId}>
                  <DataTableCell className="pl-6">
                    <span className="flex items-center gap-2.5 font-medium text-ink">
                      <Avatar name={member.name} />
                      {member.name}
                    </span>
                  </DataTableCell>
                  <DataTableCell>{member.email}</DataTableCell>
                  <DataTableCell>
                    {canEdit && !isSelf ? (
                      <ActionForm action={updateProjectMemberRole} label={`Role for ${member.name}`} className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="projectId" value={projectId} />
                        <input type="hidden" name="userId" value={member.userId} />
                        <NativeSelect name="role" defaultValue={member.role} aria-label={`Role for ${member.name}`} className="w-32">
                          <option value="member">Member</option>
                          <option value="admin">Lead</option>
                        </NativeSelect>
                        <SubmitButton variant="outline" size="sm">
                          Save
                        </SubmitButton>
                      </ActionForm>
                    ) : (
                      <Pill tone={member.role === "admin" ? "info" : "neutral"}>{member.role === "admin" ? "Lead" : "Member"}</Pill>
                    )}
                  </DataTableCell>
                  {canEdit ? (
                    <DataTableCell className="pr-6">
                      {isSelf ? (
                        <span className="text-xs text-ink-3">You</span>
                      ) : (
                        <RemoveMemberButton
                          projectId={projectId}
                          projectKey={projectKey}
                          userId={member.userId}
                          name={member.name}
                          openTasks={openTasks.get(member.userId) ?? 0}
                        />
                      )}
                    </DataTableCell>
                  ) : null}
                </DataTableRow>
              );
            })}
        />
      )}

      {canEdit ? (
        <div className="px-6 pt-5 pb-6">
          {candidates.length > 0 ? (
            <ActionForm action={addProjectMember} label="Add member" className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(12rem,1fr)_minmax(8rem,10rem)_auto]">
              <input type="hidden" name="projectId" value={projectId} />
              <Field label="Person">
                <NativeSelect name="userId" required defaultValue="">
                  <option value="" disabled>
                    Choose a person
                  </option>
                  {candidates.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name} ({person.email})
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Role">
                <NativeSelect name="role" defaultValue="member">
                  <option value="member">Member</option>
                  <option value="admin">Lead</option>
                </NativeSelect>
              </Field>
              <SubmitButton>Add member</SubmitButton>
            </ActionForm>
          ) : (
            <p className="text-xs text-ink-3">Everyone in the directory is already a member.</p>
          )}
        </div>
      ) : null}

      {/* Only system admins invite people (migration 0027); Leads add people who already have an account. */}
      {canEdit && !isSysadmin ? (
        <p className="border-t border-border px-6 pt-4 pb-6 text-xs text-ink-3">
          Someone new who has not signed in yet? Ask a system admin to invite them; once they have an account you can
          add them here.
        </p>
      ) : null}
      {canEdit && isSysadmin ? (
        <div className="border-t border-border px-6 pt-5 pb-6">
          <h3 className="text-[13px] font-semibold text-ink">Invite by email</h3>
          <p className="mt-1 mb-4 text-xs text-ink-3">
            For someone who has not signed in yet. They join this project with the role you choose here.
          </p>
          <InviteForm variant="project" projectId={projectId} inviterName={inviterName} timeZone={timeZone} />
        </div>
      ) : null}
    </Panel>
  );
}
