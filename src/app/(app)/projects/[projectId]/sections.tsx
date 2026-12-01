import { format, parseISO } from "date-fns";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { InviteForm } from "@/components/invitations/invite-form";
import { NativeSelect } from "@/components/native-select";
import { Avatar } from "@/components/dash/avatar";
import { DefinitionList } from "@/components/dash/definition-list";
import { EmptyState } from "@/components/dash/empty-state";
import { Panel } from "@/components/dash/panel";
import { Pill, Tag } from "@/components/dash/pill";
import { DataTable, DataTableBody, DataTableCell, DataTableHead, DataTableHeader, DataTableRow } from "@/components/dash/data-table";
import { Input } from "@/components/ui/input";
import { dayCapacity, leaveLabel, type LeavePortion } from "@/lib/domain/availability";
import type { LeaveRow, ProjectDetail, ProjectMember } from "@/lib/data/projects";
import {
  addLeave,
  addProjectMember,
  removeLeave,
  removeProjectMember,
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
      subtitle={canEdit ? "Client code, default estimate, staleness rule and the project's daily standup" : "Read-only for members"}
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
            <Input name="clientCode" defaultValue={project.clientCode} required maxLength={40} />
          </Field>
          <Field label="Default estimate (h)">
            <Input name="defaultEstimateH" type="number" min="0.25" step="0.25" defaultValue={project.defaultEstimateH} required />
          </Field>
          <Field label="Stale after (working days)">
            <Input name="staleDays" type="number" min="1" max="60" step="1" defaultValue={project.staleDays} required />
          </Field>
          <Field label="Standup time">
            <Input name="standupTime" type="time" defaultValue={project.standupTime} required />
          </Field>
          <Field label="Timebox (min)">
            <Input name="timeboxMin" type="number" min="5" max="120" step="1" defaultValue={project.timeboxMin} required />
          </Field>
          <Field label="Time zone">
            <Input name="timezone" defaultValue={project.timezone} required maxLength={64} />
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
            { label: "Standup", value: `${project.standupTime} (${project.timezone}) · ${project.timeboxMin} min` },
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
  members,
  directory,
  canEdit,
  currentUserId,
  inviterName,
  timeZone,
}: {
  projectId: string;
  members: ProjectMember[];
  directory: { id: string; name: string; email: string }[];
  canEdit: boolean;
  currentUserId: string;
  inviterName: string;
  timeZone: string;
}) {
  const memberIds = new Set(members.map((m) => m.userId));
  const candidates = directory.filter((person) => !memberIds.has(person.id));

  return (
    <Panel
      title="Members"
      subtitle="People who can see this project. Admins manage settings, members and leave. Planned work comes from the tasks assigned to each person."
      padded={false}
    >
      {members.length === 0 ? (
        <div className="px-6 pb-6">
          <EmptyState title="No members yet." />
        </div>
      ) : (
        <DataTable label="Project members">
          <DataTableHeader>
            <DataTableRow>
              <DataTableHead className="pl-6">Name</DataTableHead>
              <DataTableHead>Email</DataTableHead>
              <DataTableHead>Role</DataTableHead>
              {canEdit ? <DataTableHead className="pr-6">Actions</DataTableHead> : null}
            </DataTableRow>
          </DataTableHeader>
          <DataTableBody>
            {members.map((member) => {
              const isSelf = member.userId === currentUserId;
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
                          <option value="admin">Admin</option>
                        </NativeSelect>
                        <SubmitButton variant="outline" size="sm">
                          Save
                        </SubmitButton>
                      </ActionForm>
                    ) : (
                      <Pill tone={member.role === "admin" ? "info" : "neutral"}>{member.role === "admin" ? "Admin" : "Member"}</Pill>
                    )}
                  </DataTableCell>
                  {canEdit ? (
                    <DataTableCell className="pr-6">
                      {isSelf ? (
                        <span className="text-xs text-ink-3">You</span>
                      ) : (
                        <ActionForm action={removeProjectMember} label={`Remove ${member.name}`}>
                          <input type="hidden" name="projectId" value={projectId} />
                          <input type="hidden" name="userId" value={member.userId} />
                          <SubmitButton variant="ghost" size="sm" className="text-ink-2">
                            Remove
                          </SubmitButton>
                        </ActionForm>
                      )}
                    </DataTableCell>
                  ) : null}
                </DataTableRow>
              );
            })}
          </DataTableBody>
        </DataTable>
      )}

      {canEdit ? (
        <div className="px-6 pt-5 pb-6">
          {candidates.length > 0 ? (
            <ActionForm action={addProjectMember} label="Add member" className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_auto]">
              <input type="hidden" name="projectId" value={projectId} />
              <Field label="Person" className="col-span-2 sm:col-span-1">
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
                  <option value="admin">Admin</option>
                </NativeSelect>
              </Field>
              <SubmitButton>Add member</SubmitButton>
            </ActionForm>
          ) : (
            <p className="text-xs text-ink-3">Everyone in the directory is already a member.</p>
          )}
        </div>
      ) : null}

      {canEdit ? (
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

// ---------------------------------------------------------------------------
// Leave (FR-TEAM-03; NFR-07: no reason is recorded)
// ---------------------------------------------------------------------------
export function LeaveSection({
  projectId,
  members,
  leave,
  canEdit,
}: {
  projectId: string;
  members: ProjectMember[];
  leave: LeaveRow[];
  canEdit: boolean;
}) {
  const memberById = new Map(members.map((m) => [m.userId, m]));

  return (
    <Panel
      title="Leave"
      subtitle="Upcoming leave for project members. A half day halves that day's capacity. No reason is recorded."
      padded={false}
    >
      {leave.length === 0 ? (
        <div className="px-6 pb-6">
          <EmptyState title="No upcoming leave." />
        </div>
      ) : (
        <DataTable label="Upcoming leave">
          <DataTableHeader>
            <DataTableRow>
              <DataTableHead className="pl-6">Person</DataTableHead>
              <DataTableHead>Date</DataTableHead>
              <DataTableHead>Leave</DataTableHead>
              <DataTableHead>Capacity that day</DataTableHead>
              {canEdit ? <DataTableHead className="pr-6">Remove</DataTableHead> : null}
            </DataTableRow>
          </DataTableHeader>
          <DataTableBody>
            {leave.map((entry) => {
              const member = memberById.get(entry.userId);
              const hoursPerDay = member?.hoursPerDay ?? 8;
              const capacity = dayCapacity({
                hoursPerDay,
                leavePortion: entry.portion as LeavePortion,
                isHoliday: false,
                nonProjectHours: 0,
              });
              return (
                <DataTableRow key={entry.id}>
                  <DataTableCell className="pl-6 font-medium text-ink">{member?.name ?? "Unknown"}</DataTableCell>
                  <DataTableCell>{formatDay(entry.date)}</DataTableCell>
                  <DataTableCell>
                    <Tag tone={entry.portion >= 1 ? "warning" : "muted"}>{leaveLabel(entry.portion)}</Tag>
                  </DataTableCell>
                  <DataTableCell className="num text-ink-2">
                    {capacity} h of {hoursPerDay} h
                  </DataTableCell>
                  {canEdit ? (
                    <DataTableCell className="pr-6">
                      <ActionForm action={removeLeave} label={`Remove leave for ${member?.name ?? "this person"}`}>
                        <input type="hidden" name="leaveId" value={entry.id} />
                        <input type="hidden" name="projectId" value={projectId} />
                        <SubmitButton variant="ghost" size="sm" className="text-ink-2">
                          Remove
                        </SubmitButton>
                      </ActionForm>
                    </DataTableCell>
                  ) : null}
                </DataTableRow>
              );
            })}
          </DataTableBody>
        </DataTable>
      )}

      {canEdit && members.length > 0 ? (
        <div className="px-6 pt-5 pb-6">
          <ActionForm action={addLeave} label="Add leave" className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,11rem)_minmax(0,9rem)_auto]">
            <input type="hidden" name="projectId" value={projectId} />
            <Field label="Person" className="col-span-2 sm:col-span-1">
              <NativeSelect name="userId" required defaultValue="">
                <option value="" disabled>
                  Choose a member
                </option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Date">
              <Input name="date" type="date" required />
            </Field>
            <Field label="Portion">
              <NativeSelect name="portion" defaultValue="1">
                <option value="1">Full day</option>
                <option value="0.5">Half day</option>
              </NativeSelect>
            </Field>
            <SubmitButton>Add leave</SubmitButton>
          </ActionForm>
        </div>
      ) : null}
    </Panel>
  );
}
