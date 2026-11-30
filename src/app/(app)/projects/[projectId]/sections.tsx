import { format, parseISO } from "date-fns";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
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

// Sections of the project screen (S4). Edit controls render only for project admins and
// system admins; RLS refuses the same writes for everyone else.

const inputClass = "h-10 text-base";

export function formatDay(date: string): string {
  return format(parseISO(date), "EEE d MMM yyyy");
}

function SectionHeading({ title, description }: { title: string; description?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <h2 className="text-3xl font-semibold tracking-tight">{title}</h2>
      {description ? <p className="text-lg text-muted-foreground">{description}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
export function SettingsSection({ project, canEdit }: { project: ProjectDetail; canEdit: boolean }) {
  return (
    <section aria-labelledby="settings-heading" className="flex flex-col gap-4">
      <h2 id="settings-heading" className="text-3xl font-semibold tracking-tight">
        Settings
      </h2>
      {canEdit ? (
        <ActionForm
          action={updateProjectSettings}
          label="Project settings"
          className="flex flex-wrap items-end gap-4"
        >
          <input type="hidden" name="projectId" value={project.id} />
          <Field label="Name" className="min-w-64 flex-1">
            <Input name="name" defaultValue={project.name} required maxLength={120} className={inputClass} />
          </Field>
          <Field label="Client code">
            <Input name="clientCode" defaultValue={project.clientCode} required maxLength={40} className={inputClass} />
          </Field>
          <Field label="Default estimate (h)">
            <Input
              name="defaultEstimateH"
              type="number"
              min="0.25"
              step="0.25"
              defaultValue={project.defaultEstimateH}
              required
              className={`${inputClass} w-32`}
            />
          </Field>
          <Field label="Stale after (working days)">
            <Input
              name="staleDays"
              type="number"
              min="1"
              max="60"
              step="1"
              defaultValue={project.staleDays}
              required
              className={`${inputClass} w-32`}
            />
          </Field>
          <Button type="submit" size="lg" className="h-10 text-base">
            Save settings
          </Button>
        </ActionForm>
      ) : (
        <dl className="grid grid-cols-2 gap-x-8 gap-y-2 text-lg sm:grid-cols-4">
          <dt className="text-muted-foreground">Client code</dt>
          <dd>{project.clientCode}</dd>
          <dt className="text-muted-foreground">Default estimate</dt>
          <dd>{project.defaultEstimateH} h</dd>
          <dt className="text-muted-foreground">Stale after</dt>
          <dd>{project.staleDays} working days</dd>
        </dl>
      )}
    </section>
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
}: {
  projectId: string;
  members: ProjectMember[];
  directory: { id: string; name: string; email: string }[];
  canEdit: boolean;
  currentUserId: string;
}) {
  const memberIds = new Set(members.map((m) => m.userId));
  const candidates = directory.filter((person) => !memberIds.has(person.id));

  return (
    <section className="flex flex-col gap-4">
      <SectionHeading
        title="Members"
        description="People who can see this project. Admins manage settings, members, allocations and leave."
      />

      <Table className="text-lg">
        <TableHeader>
          <TableRow>
            <TableHead className="text-base">Name</TableHead>
            <TableHead className="text-base">Email</TableHead>
            <TableHead className="text-base">Role</TableHead>
            {canEdit ? <TableHead className="text-base">Actions</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {members.map((member) => {
            const isSelf = member.userId === currentUserId;
            return (
              <TableRow key={member.userId}>
                <TableCell className="font-medium">{member.name}</TableCell>
                <TableCell>{member.email}</TableCell>
                <TableCell>
                  {canEdit && !isSelf ? (
                    <ActionForm action={updateProjectMemberRole} label={`Role for ${member.name}`} className="flex flex-wrap items-center gap-2">
                      <input type="hidden" name="projectId" value={projectId} />
                      <input type="hidden" name="userId" value={member.userId} />
                      <NativeSelect name="role" defaultValue={member.role} aria-label={`Role for ${member.name}`}>
                        <option value="member">Member</option>
                        <option value="admin">Admin</option>
                      </NativeSelect>
                      <Button type="submit" variant="outline" className="h-10 text-base">
                        Save
                      </Button>
                    </ActionForm>
                  ) : (
                    <span>{member.role === "admin" ? "Admin" : "Member"}</span>
                  )}
                </TableCell>
                {canEdit ? (
                  <TableCell>
                    {isSelf ? (
                      <span className="text-base text-muted-foreground">You</span>
                    ) : (
                      <ActionForm action={removeProjectMember} label={`Remove ${member.name}`} className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="projectId" value={projectId} />
                        <input type="hidden" name="userId" value={member.userId} />
                        <Button type="submit" variant="destructive" className="h-10 text-base">
                          Remove
                        </Button>
                      </ActionForm>
                    )}
                  </TableCell>
                ) : null}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      {canEdit ? (
        candidates.length > 0 ? (
          <ActionForm action={addProjectMember} label="Add member" className="flex flex-wrap items-end gap-4">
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
                <option value="admin">Admin</option>
              </NativeSelect>
            </Field>
            <Button type="submit" size="lg" className="h-10 text-base">
              Add member
            </Button>
          </ActionForm>
        ) : (
          <p className="text-lg text-muted-foreground">Everyone in the directory is already a member.</p>
        )
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Allocations (FR-TEAM-02: total over 100% on any day is flagged)
// ---------------------------------------------------------------------------
function OverAllocationBadge({ periods }: { periods: OverAllocation[] }) {
  const first = periods[0];
  const range = first.toDate
    ? `${formatDay(first.fromDate)} – ${formatDay(first.toDate)}`
    : `from ${formatDay(first.fromDate)}`;
  return (
    <span className="flex flex-col gap-1">
      <Badge variant="destructive" className="h-auto py-1 text-sm">
        Over-allocated: {first.totalPercent}%
      </Badge>
      <span className="text-sm text-muted-foreground">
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
    <section className="flex flex-col gap-4">
      <SectionHeading
        title="Allocations"
        description="Share of each person's time on this project. Totals above 100% across all projects are flagged."
      />

      {flagged.length > 0 ? (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-lg">
          <p className="font-medium text-destructive">
            {flagged.length === 1 ? "1 person is" : `${flagged.length} people are`} allocated above 100%:
          </p>
          <ul className="mt-2 list-disc pl-6">
            {flagged.map((m) => (
              <li key={m.userId}>
                {m.name}: {overAllocations.get(m.userId)?.[0]?.totalPercent}% in total
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {allocations.length === 0 ? (
        <p className="text-lg text-muted-foreground">No allocations yet.</p>
      ) : (
        <Table className="text-lg">
          <TableHeader>
            <TableRow>
              <TableHead className="text-base">Person</TableHead>
              <TableHead className="text-base">Percent</TableHead>
              <TableHead className="text-base">From</TableHead>
              <TableHead className="text-base">To</TableHead>
              <TableHead className="text-base">Status</TableHead>
              {canEdit ? <TableHead className="text-base">Remove</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {allocations.map((allocation) => {
              const name = nameOf.get(allocation.userId) ?? "Former member";
              const over = overAllocations.get(allocation.userId);
              const formId = `allocation-${allocation.id}`;
              return (
                <TableRow key={allocation.id}>
                  <TableCell className="font-medium">{name}</TableCell>
                  {canEdit ? (
                    <>
                      <TableCell>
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
                          className={`${inputClass} w-24`}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          form={formId}
                          name="fromDate"
                          type="date"
                          defaultValue={allocation.fromDate}
                          required
                          aria-label={`Start date for ${name}`}
                          className={inputClass}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          form={formId}
                          name="toDate"
                          type="date"
                          defaultValue={allocation.toDate ?? ""}
                          aria-label={`End date for ${name} (optional)`}
                          className={inputClass}
                        />
                      </TableCell>
                    </>
                  ) : (
                    <>
                      <TableCell>{allocation.percent}%</TableCell>
                      <TableCell>{formatDay(allocation.fromDate)}</TableCell>
                      <TableCell>{allocation.toDate ? formatDay(allocation.toDate) : "Ongoing"}</TableCell>
                    </>
                  )}
                  <TableCell>
                    <div className="flex flex-col gap-2">
                      {over ? <OverAllocationBadge periods={over} /> : <Badge variant="secondary" className="text-sm">Within 100%</Badge>}
                      {canEdit ? (
                        <ActionForm
                          id={formId}
                          action={updateAllocation}
                          label={`Save allocation for ${name}`}
                          className="flex flex-wrap gap-2"
                        >
                          {/* The inputs in this row's other cells join this form through their `form` attribute. */}
                          <input type="hidden" name="allocationId" value={allocation.id} />
                          <input type="hidden" name="projectId" value={projectId} />
                          <input type="hidden" name="userId" value={allocation.userId} />
                          <Button type="submit" variant="outline" className="h-10 text-base">
                            Save
                          </Button>
                        </ActionForm>
                      ) : null}
                    </div>
                  </TableCell>
                  {canEdit ? (
                    <TableCell>
                      <ActionForm action={deleteAllocation} label={`Remove allocation for ${name}`}>
                        <input type="hidden" name="allocationId" value={allocation.id} />
                        <input type="hidden" name="projectId" value={projectId} />
                        <Button type="submit" variant="destructive" className="h-10 text-base">
                          Remove
                        </Button>
                      </ActionForm>
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {canEdit && members.length > 0 ? (
        <ActionForm action={createAllocation} label="Add allocation" className="flex flex-wrap items-end gap-4">
          <input type="hidden" name="projectId" value={projectId} />
          <Field label="Person">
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
            <Input name="percent" type="number" min="1" max="100" step="0.01" required className={`${inputClass} w-24`} />
          </Field>
          <Field label="From">
            <Input name="fromDate" type="date" required className={inputClass} />
          </Field>
          <Field label="To (optional)">
            <Input name="toDate" type="date" className={inputClass} />
          </Field>
          <Button type="submit" size="lg" className="h-10 text-base">
            Add allocation
          </Button>
        </ActionForm>
      ) : null}
    </section>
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
    <section className="flex flex-col gap-4">
      <SectionHeading
        title="Leave"
        description="Upcoming leave for project members. A half day halves that day's capacity. No reason is recorded."
      />

      {leave.length === 0 ? (
        <p className="text-lg text-muted-foreground">No upcoming leave.</p>
      ) : (
        <Table className="text-lg">
          <TableHeader>
            <TableRow>
              <TableHead className="text-base">Person</TableHead>
              <TableHead className="text-base">Date</TableHead>
              <TableHead className="text-base">Leave</TableHead>
              <TableHead className="text-base">Capacity that day</TableHead>
              {canEdit ? <TableHead className="text-base">Remove</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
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
                <TableRow key={entry.id}>
                  <TableCell className="font-medium">{member?.name ?? "Unknown"}</TableCell>
                  <TableCell>{formatDay(entry.date)}</TableCell>
                  <TableCell>{leaveLabel(entry.portion)}</TableCell>
                  <TableCell>
                    {capacity} h of {hoursPerDay} h
                  </TableCell>
                  {canEdit ? (
                    <TableCell>
                      <ActionForm action={removeLeave} label={`Remove leave for ${member?.name ?? "this person"}`}>
                        <input type="hidden" name="leaveId" value={entry.id} />
                        <input type="hidden" name="projectId" value={projectId} />
                        <Button type="submit" variant="destructive" className="h-10 text-base">
                          Remove
                        </Button>
                      </ActionForm>
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {canEdit && members.length > 0 ? (
        <ActionForm action={addLeave} label="Add leave" className="flex flex-wrap items-end gap-4">
          <input type="hidden" name="projectId" value={projectId} />
          <Field label="Person">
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
            <Input name="date" type="date" required className={inputClass} />
          </Field>
          <Field label="Portion">
            <NativeSelect name="portion" defaultValue="1">
              <option value="1">Full day</option>
              <option value="0.5">Half day</option>
            </NativeSelect>
          </Field>
          <Button type="submit" size="lg" className="h-10 text-base">
            Add leave
          </Button>
        </ActionForm>
      ) : null}
    </section>
  );
}
