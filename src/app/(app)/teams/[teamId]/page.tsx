import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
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

// Team setup (FR-TEAM-01, FR-TEAM-05 several leads, FR-TEAM-06 one lead per member).
// System admins manage leads and membership; leads change settings and reassign members.
// The controls shown are UX only: RLS enforces the same rules.

const inputClass = "h-10 text-base";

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
      return <p className="text-lg text-destructive">{error.message} Please refresh.</p>;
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
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-4">
        <Link href="/teams" className="text-lg underline-offset-4 hover:underline">
          Back to teams
        </Link>
        <h1 className="text-5xl font-semibold tracking-tight">{team.name}</h1>
        <Link
          href={`/teams/${team.id}/board`}
          className="w-fit rounded-lg bg-primary px-5 py-3 text-lg font-medium text-primary-foreground hover:bg-primary/80"
        >
          Open Team Board
        </Link>
        <p className="text-2xl">
          Standup at {team.standupTime} ({team.timezone}), {team.timeboxMin} minutes
        </p>
      </div>

      {canEditSettings ? (
        <section className="flex flex-col gap-4">
          <h2 className="text-3xl font-semibold tracking-tight">Settings</h2>
          <ActionForm action={updateTeamSettings} label="Team settings" className="flex flex-wrap items-end gap-4">
            <input type="hidden" name="teamId" value={team.id} />
            <Field label="Name" className="min-w-64 flex-1">
              <Input name="name" defaultValue={team.name} required maxLength={120} className={inputClass} />
            </Field>
            <Field label="Standup time">
              <Input name="standupTime" type="time" defaultValue={team.standupTime} required className={inputClass} />
            </Field>
            <Field label="Timebox (minutes)">
              <Input
                name="timeboxMin"
                type="number"
                min="5"
                max="120"
                defaultValue={team.timeboxMin}
                required
                className={`${inputClass} w-28`}
              />
            </Field>
            <Field label="Time zone">
              <Input name="timezone" defaultValue={team.timezone} required className={`${inputClass} w-48`} />
            </Field>
            <Button type="submit" size="lg" className="h-10 text-base">
              Save settings
            </Button>
          </ActionForm>
        </section>
      ) : null}

      <Separator />

      <section className="flex flex-col gap-4">
        <h2 className="text-3xl font-semibold tracking-tight">Leads</h2>
        <PeopleTable
          people={leads}
          emptyText="No leads yet."
          removeAction={isSysadmin ? removeTeamLead : null}
          teamId={team.id}
          removeLabel="Remove lead"
        />
        {isSysadmin && leadCandidates.length > 0 ? (
          <ActionForm action={addTeamLead} label="Add lead" className="flex flex-wrap items-end gap-4">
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
            <Button type="submit" size="lg" className="h-10 text-base">
              Add lead
            </Button>
          </ActionForm>
        ) : null}
      </section>

      <Separator />

      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-3xl font-semibold tracking-tight">Members</h2>
          <p className="text-lg text-muted-foreground">Each member reports to one lead of this team.</p>
        </div>

        {members.length === 0 ? (
          <p className="text-lg text-muted-foreground">No members yet.</p>
        ) : (
          <Table className="text-lg">
            <TableHeader>
              <TableRow>
                <TableHead className="text-base">Name</TableHead>
                <TableHead className="text-base">Email</TableHead>
                <TableHead className="text-base">Lead</TableHead>
                {isSysadmin ? <TableHead className="text-base">Remove</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((member) => (
                <TableRow key={member.userId}>
                  <TableCell className="font-medium">{member.name}</TableCell>
                  <TableCell>{member.email}</TableCell>
                  <TableCell>
                    {canEditSettings && leads.length > 0 ? (
                      <ActionForm
                        action={setMemberLead}
                        label={`Lead for ${member.name}`}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <input type="hidden" name="teamId" value={team.id} />
                        <input type="hidden" name="userId" value={member.userId} />
                        <NativeSelect name="leadId" defaultValue={member.leadId ?? ""} aria-label={`Lead for ${member.name}`}>
                          <option value="">No lead</option>
                          {leads.map((l) => (
                            <option key={l.userId} value={l.userId}>
                              {l.name}
                            </option>
                          ))}
                        </NativeSelect>
                        <Button type="submit" variant="outline" className="h-10 text-base">
                          Save
                        </Button>
                      </ActionForm>
                    ) : member.leadId ? (
                      leadName.get(member.leadId) ?? "Unknown"
                    ) : (
                      <span className="text-muted-foreground">No lead</span>
                    )}
                  </TableCell>
                  {isSysadmin ? (
                    <TableCell>
                      <ActionForm action={removeTeamMember} label={`Remove ${member.name}`}>
                        <input type="hidden" name="teamId" value={team.id} />
                        <input type="hidden" name="userId" value={member.userId} />
                        <Button type="submit" variant="destructive" className="h-10 text-base">
                          Remove
                        </Button>
                      </ActionForm>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {isSysadmin && memberCandidates.length > 0 ? (
          <ActionForm action={addTeamMember} label="Add team member" className="flex flex-wrap items-end gap-4">
            <input type="hidden" name="teamId" value={team.id} />
            <Field label="Person">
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
            <Button type="submit" size="lg" className="h-10 text-base">
              Add member
            </Button>
          </ActionForm>
        ) : null}
      </section>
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
    return <p className="text-lg text-muted-foreground">{emptyText}</p>;
  }
  return (
    <Table className="text-lg">
      <TableHeader>
        <TableRow>
          <TableHead className="text-base">Name</TableHead>
          <TableHead className="text-base">Email</TableHead>
          {removeAction ? <TableHead className="text-base">Remove</TableHead> : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {people.map((person) => (
          <TableRow key={person.userId}>
            <TableCell className="font-medium">{person.name}</TableCell>
            <TableCell>{person.email}</TableCell>
            {removeAction ? (
              <TableCell>
                <ActionForm action={removeAction} label={`${removeLabel}: ${person.name}`}>
                  <input type="hidden" name="teamId" value={teamId} />
                  <input type="hidden" name="userId" value={person.userId} />
                  <Button type="submit" variant="destructive" className="h-10 text-base">
                    Remove
                  </Button>
                </ActionForm>
              </TableCell>
            ) : null}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
