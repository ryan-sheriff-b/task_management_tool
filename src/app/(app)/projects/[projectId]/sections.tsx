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
import type { OverAllocation } from "@/lib/domain/allocation";
import { dayCapacity, leaveLabel, type LeavePortion } from "@/lib/domain/availability";
import type { AllocationRow, LeaveRow, ProjectDetail, ProjectMember } from "@/lib/data/projects";
import {
  addLeave,
  addProjectMember,
  createAllocation,
  deleteAllocation,
  removeLeave,
  removeProjectMember,
  updateAllocation,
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
      subtitle="People who can see this project. Admins manage settings, members, allocations and leave."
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
// Allocations (FR-TEAM-02: totals above the planned limit, default 80%, are refused by the database)
// ---------------------------------------------------------------------------
function OverAllocationTag({ periods }: { periods: OverAllocation[] }) {
  const first = periods[0];
  const range = first.toDate
    ? `${formatDay(first.fromDate)} – ${formatDay(first.toDate)}`
    : `from ${formatDay(first.fromDate)}`;
  return (
    <span className="flex flex-col items-start gap-1">
      <Tag tone="critical">Above planned limit: {first.totalPercent}%</Tag>
      <span className="text-xs text-ink-3">
        {range}, across all projects
        {periods.length > 1 ? ` (+${periods.length - 1} more period${periods.length > 2 ? "s" : ""})` : ""}
      </span>
    </span>
  );
}

export function AllocationsSection({
  projectId,
  members,
  allocations,
  overAllocations,
  canEdit,
}: {
  projectId: string;
  members: ProjectMember[];
  allocations: AllocationRow[];
  overAllocations: Map<string, OverAllocation[]>;
  canEdit: boolean;
}) {
  const nameOf = new Map(members.map((m) => [m.userId, m.name]));
  const flagged = members.filter((m) => overAllocations.has(m.userId));

  return (
    <Panel
      title="Allocations"
      subtitle="Share of each person's time on this project. A person can be planned up to 80% across all projects; 20% stays free for ad hoc work. Use the Allocation tab to plan a whole week."
      padded={false}
    >
      {flagged.length > 0 ? (
        <div role="alert" className="tone-critical tint mx-6 mb-5 rounded-[10px] border border-border p-3.5 text-[13px] text-ink">
          <p className="font-medium">
            {flagged.length === 1 ? "1 person is" : `${flagged.length} people are`} planned above the 80% limit (set before the limit existed):
          </p>
          <ul className="mt-1.5 flex list-disc flex-col gap-0.5 pl-5 text-ink-2">
            {flagged.map((m) => (
              <li key={m.userId}>
                {m.name}: {overAllocations.get(m.userId)?.[0]?.totalPercent}% in total
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {allocations.length === 0 ? (
        <div className="px-6 pb-6">
          <EmptyState title="No allocations yet." />
        </div>
      ) : (
        <DataTable label="Allocations">
          <DataTableHeader>
            <DataTableRow>
              <DataTableHead className="pl-6">Person</DataTableHead>
              <DataTableHead>Percent</DataTableHead>
              <DataTableHead>From</DataTableHead>
              <DataTableHead>To</DataTableHead>
              <DataTableHead>Status</DataTableHead>
              {canEdit ? <DataTableHead className="pr-6">Remove</DataTableHead> : null}
            </DataTableRow>
          </DataTableHeader>
          <DataTableBody>
            {allocations.map((allocation) => {
              const name = nameOf.get(allocation.userId) ?? "Former member";
              const over = overAllocations.get(allocation.userId);
              const formId = `allocation-${allocation.id}`;
              return (
                <DataTableRow key={allocation.id}>
                  <DataTableCell className="pl-6">
                    <span className="flex items-center gap-2.5 font-medium text-ink">
                      <Avatar name={name} />
                      {name}
                    </span>
                  </DataTableCell>
                  {canEdit ? (
                    <>
                      <DataTableCell>
                        <Input
                          form={formId}
                          name="percent"
                          type="number"
                          min="1"
                          max="100"
                          step="0.01"
                          defaultValue={allocation.percent}
                          required
                          aria-label={`Percent for ${name}`}
                          className="w-24"
                        />
                      </DataTableCell>
                      <DataTableCell>
                        <Input
                          form={formId}
                          name="fromDate"
                          type="date"
                          defaultValue={allocation.fromDate}
                          required
                          aria-label={`Start date for ${name}`}
                        />
                      </DataTableCell>
                      <DataTableCell>
                        <Input
                          form={formId}
                          name="toDate"
                          type="date"
                          defaultValue={allocation.toDate ?? ""}
                          aria-label={`End date for ${name} (optional)`}
                        />
                      </DataTableCell>
                    </>
                  ) : (
                    <>
                      <DataTableCell className="num text-ink">{allocation.percent}%</DataTableCell>
                      <DataTableCell>{formatDay(allocation.fromDate)}</DataTableCell>
                      <DataTableCell>{allocation.toDate ? formatDay(allocation.toDate) : "Ongoing"}</DataTableCell>
                    </>
                  )}
                  <DataTableCell>
                    <div className="flex flex-col items-start gap-2">
                      {over ? <OverAllocationTag periods={over} /> : <Tag tone="muted">Within limit</Tag>}
                      {canEdit ? (
                        <ActionForm id={formId} action={updateAllocation} label={`Save allocation for ${name}`} className="flex flex-wrap gap-2">
                          {/* The inputs in this row's other cells join this form through their `form` attribute. */}
                          <input type="hidden" name="allocationId" value={allocation.id} />
                          <input type="hidden" name="projectId" value={projectId} />
                          <input type="hidden" name="userId" value={allocation.userId} />
                          <SubmitButton variant="outline" size="sm">
                            Save
                          </SubmitButton>
                        </ActionForm>
                      ) : null}
                    </div>
                  </DataTableCell>
                  {canEdit ? (
                    <DataTableCell className="pr-6">
                      <ActionForm action={deleteAllocation} label={`Remove allocation for ${name}`}>
                        <input type="hidden" name="allocationId" value={allocation.id} />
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
          <ActionForm action={createAllocation} label="Add allocation" className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_7rem_minmax(0,11rem)_minmax(0,11rem)_auto]">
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
            <Field label="Percent">
              <Input name="percent" type="number" min="1" max="100" step="0.01" required />
            </Field>
            <Field label="From">
              <Input name="fromDate" type="date" required />
            </Field>
            <Field label="To (optional)">
              <Input name="toDate" type="date" />
            </Field>
            <SubmitButton>Add allocation</SubmitButton>
          </ActionForm>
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
