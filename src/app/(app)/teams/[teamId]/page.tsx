import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { z } from "zod";
import { ArrowLeftIcon } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Avatar } from "@/components/dash/avatar";
import { DataTable, DataTableBody, DataTableCell, DataTableHead, DataTableHeader, DataTableRow } from "@/components/dash/data-table";
import { EmptyState } from "@/components/dash/empty-state";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";
import { Pill } from "@/components/dash/pill";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getProfile } from "@/lib/auth/guards";
import { DataError, listDirectory } from "@/lib/data/projects";
import { getTeam, listTeamLeads, listTeamMembers, type TeamPerson } from "@/lib/data/teams";
import {
  addTeamLead,
  addTeamMember,
  removeTeamLead,
  removeTeamMember,
  setMemberLead,
  updateTeamSettings,
} from "../actions";
import { SubmitButton } from "@/components/submit-button";

// Team setup (FR-TEAM-01, FR-TEAM-05 several leads, FR-TEAM-06 one lead per member).
// System admins manage leads and membership; leads change settings and reassign members.
// The controls shown are UX only: RLS enforces the same rules.

export default async function TeamPage({ params }: { params: Promise<{ teamId: string }> }) {
  const { teamId } = await params;
  const parsedId = z.uuid().safeParse(teamId);
  if (!parsedId.success) {
    notFound();
  }

  try {
    return await TeamDetail({ teamId: parsedId.data });
  } catch (error) {
    if (error instanceof DataError) {
      return <p className="text-sm text-ink">{error.message} Please refresh.</p>;
    }
    throw error;
  }
}

async function TeamDetail({ teamId }: { teamId: string }) {
  const [profile, team] = await Promise.all([getProfile(), getTeam(teamId)]);
  if (!team) {
    forbidden();
  }

  const [leads, members] = await Promise.all([listTeamLeads(teamId), listTeamMembers(teamId)]);
  const isSysadmin = profile.global_role === "system_admin";
  const isLead = leads.some((l) => l.userId === profile.id);
  const canEditSettings = isSysadmin || isLead;
  const directory = isSysadmin ? await listDirectory() : [];

  const leadIds = new Set(leads.map((l) => l.userId));
  const memberIds = new Set(members.map((m) => m.userId));
  const leadCandidates = directory.filter((p) => !leadIds.has(p.id));
  const memberCandidates = directory.filter((p) => !memberIds.has(p.id));
  const leadName = new Map(leads.map((l) => [l.userId, l.name]));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Team settings"
        title={team.name}
        subtitle={`Standup at ${team.standupTime} (${team.timezone}), ${team.timeboxMin} minutes`}
        actions={
          <>
            <Link href="/teams" className={buttonVariants({ variant: "outline" })}>
              <ArrowLeftIcon aria-hidden="true" />
              Back to teams
            </Link>
            <Link href={`/teams/${team.id}/board`} className={buttonVariants()}>
              Open Team Board
            </Link>
          </>
        }
      />

      {canEditSettings ? (
        <Panel title="Settings" subtitle="Name, standup time, timebox and time zone">
          <ActionForm
            action={updateTeamSettings}
            label="Team settings"
            className="grid grid-cols-2 items-end gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)_auto]"
          >
            <input type="hidden" name="teamId" value={team.id} />
            <Field label="Name" className="col-span-2 md:col-span-1">
              <Input name="name" defaultValue={team.name} required maxLength={120} />
            </Field>
            <Field label="Standup time">
              <Input name="standupTime" type="time" defaultValue={team.standupTime} required />
            </Field>
            <Field label="Timebox (minutes)">
              <Input name="timeboxMin" type="number" min="5" max="120" defaultValue={team.timeboxMin} required />
            </Field>
            <Field label="Time zone">
              <Input name="timezone" defaultValue={team.timezone} required />
            </Field>
            <SubmitButton className="col-span-2 md:col-span-1">
              Save settings
            </SubmitButton>
          </ActionForm>
        </Panel>
      ) : null}

      <Panel title="Leads" subtitle="Leads run the standup and can change team settings." padded={false}>
        <PeopleTable
          people={leads}
          emptyText="No leads yet."
          removeAction={isSysadmin ? removeTeamLead : null}
          teamId={team.id}
          removeLabel="Remove lead"
        />
        {isSysadmin && leadCandidates.length > 0 ? (
          <div className="px-6 pt-5 pb-6">
            <ActionForm action={addTeamLead} label="Add lead" className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
              <input type="hidden" name="teamId" value={team.id} />
              <Field label="Person">
                <NativeSelect name="userId" required defaultValue="">
                  <option value="" disabled>
                    Choose a person
                  </option>
                  {leadCandidates.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.email})
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <SubmitButton>Add lead</SubmitButton>
            </ActionForm>
          </div>
        ) : null}
      </Panel>

      <Panel title="Members" subtitle="Each member reports to one lead of this team." padded={false}>
        {members.length === 0 ? (
          <div className="px-6 pb-6">
            <EmptyState title="No members yet." />
          </div>
        ) : (
          <DataTable label="Team members">
            <DataTableHeader>
              <DataTableRow>
                <DataTableHead className="pl-6">Name</DataTableHead>
                <DataTableHead>Email</DataTableHead>
                <DataTableHead>Lead</DataTableHead>
                {isSysadmin ? <DataTableHead className="pr-6">Remove</DataTableHead> : null}
              </DataTableRow>
            </DataTableHeader>
            <DataTableBody>
              {members.map((member) => (
                <DataTableRow key={member.userId}>
                  <DataTableCell className="pl-6">
                    <span className="flex items-center gap-2.5 font-medium text-ink">
                      <Avatar name={member.name} />
                      {member.name}
                    </span>
                  </DataTableCell>
                  <DataTableCell>{member.email}</DataTableCell>
                  <DataTableCell>
                    {canEditSettings && leads.length > 0 ? (
                      <ActionForm
                        action={setMemberLead}
                        label={`Lead for ${member.name}`}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <input type="hidden" name="teamId" value={team.id} />
                        <input type="hidden" name="userId" value={member.userId} />
                        <NativeSelect name="leadId" defaultValue={member.leadId ?? ""} aria-label={`Lead for ${member.name}`} className="w-44">
                          <option value="">No lead</option>
                          {leads.map((l) => (
                            <option key={l.userId} value={l.userId}>
                              {l.name}
                            </option>
                          ))}
                        </NativeSelect>
                        <SubmitButton variant="outline" size="sm">
                          Save
                        </SubmitButton>
                      </ActionForm>
                    ) : member.leadId ? (
                      <span className="text-ink">{leadName.get(member.leadId) ?? "Unknown"}</span>
                    ) : (
                      <Pill tone="muted">No lead</Pill>
                    )}
                  </DataTableCell>
                  {isSysadmin ? (
                    <DataTableCell className="pr-6">
                      <ActionForm action={removeTeamMember} label={`Remove ${member.name}`}>
                        <input type="hidden" name="teamId" value={team.id} />
                        <input type="hidden" name="userId" value={member.userId} />
                        <SubmitButton variant="ghost" size="sm" className="text-ink-2">
                          Remove
                        </SubmitButton>
                      </ActionForm>
                    </DataTableCell>
                  ) : null}
                </DataTableRow>
              ))}
            </DataTableBody>
          </DataTable>
        )}

        {isSysadmin && memberCandidates.length > 0 ? (
          <div className="px-6 pt-5 pb-6">
            <ActionForm action={addTeamMember} label="Add team member" className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,12rem)_auto]">
              <input type="hidden" name="teamId" value={team.id} />
              <Field label="Person" className="col-span-2 sm:col-span-1">
                <NativeSelect name="userId" required defaultValue="">
                  <option value="" disabled>
                    Choose a person
                  </option>
                  {memberCandidates.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.email})
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Lead">
                <NativeSelect name="leadId" defaultValue="">
                  <option value="">No lead yet</option>
                  {leads.map((l) => (
                    <option key={l.userId} value={l.userId}>
                      {l.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <SubmitButton>Add member</SubmitButton>
            </ActionForm>
          </div>
        ) : null}
      </Panel>
    </div>
  );
}

function PeopleTable({
  people,
  emptyText,
  removeAction,
  teamId,
  removeLabel,
}: {
  people: TeamPerson[];
  emptyText: string;
  removeAction: typeof removeTeamLead | null;
  teamId: string;
  removeLabel: string;
}) {
  if (people.length === 0) {
    return (
      <div className="px-6 pb-6">
        <EmptyState title={emptyText} />
      </div>
    );
  }
  return (
    <DataTable label="Team leads">
      <DataTableHeader>
        <DataTableRow>
          <DataTableHead className="pl-6">Name</DataTableHead>
          <DataTableHead>Email</DataTableHead>
          {removeAction ? <DataTableHead className="pr-6">Remove</DataTableHead> : null}
        </DataTableRow>
      </DataTableHeader>
      <DataTableBody>
        {people.map((person) => (
          <DataTableRow key={person.userId}>
            <DataTableCell className="pl-6">
              <span className="flex items-center gap-2.5 font-medium text-ink">
                <Avatar name={person.name} />
                {person.name}
              </span>
            </DataTableCell>
            <DataTableCell>{person.email}</DataTableCell>
            {removeAction ? (
              <DataTableCell className="pr-6">
                <ActionForm action={removeAction} label={`${removeLabel}: ${person.name}`}>
                  <input type="hidden" name="teamId" value={teamId} />
                  <input type="hidden" name="userId" value={person.userId} />
                  <SubmitButton variant="ghost" size="sm" className="text-ink-2">
                    Remove
                  </SubmitButton>
                </ActionForm>
              </DataTableCell>
            ) : null}
          </DataTableRow>
        ))}
      </DataTableBody>
    </DataTable>
  );
}
