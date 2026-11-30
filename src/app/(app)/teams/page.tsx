import Link from "next/link";
import { ChevronRightIcon } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getProfile } from "@/lib/auth/guards";
import { DataError } from "@/lib/data/projects";
import { listTeams, type TeamSummary } from "@/lib/data/teams";
import { createTeam } from "./actions";

// Team list (FR-TEAM-01). Team Board and Standup Mode arrive in blocks 5 and 6.

export default async function TeamsPage() {
  const profile = await getProfile();
  const isSysadmin = profile.global_role === "system_admin";

  let teams: TeamSummary[];
  try {
    teams = await listTeams();
  } catch (error) {
    if (error instanceof DataError) {
      return <p className="text-lg text-destructive">{error.message} Please refresh.</p>;
    }
    throw error;
  }

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-5xl font-semibold tracking-tight">Teams</h1>
        <p className="text-lg text-muted-foreground">Teams you belong to or lead.</p>
      </div>

      {teams.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-2xl">No teams yet</CardTitle>
            <CardDescription className="text-lg">
              You are not in a team. Ask a system administrator to add you.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <Table className="text-lg">
          <TableHeader>
            <TableRow>
              <TableHead className="text-base">Name</TableHead>
              <TableHead className="text-base">Standup</TableHead>
              <TableHead className="text-base">Timebox</TableHead>
              <TableHead className="text-base">Board</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {teams.map((team) => (
              <TableRow key={team.id}>
                <TableCell className="font-medium">
                  <Link href={`/teams/${team.id}`} className="underline-offset-4 hover:underline">
                    {team.name}
                  </Link>
                </TableCell>
                <TableCell>
                  {team.standupTime} ({team.timezone})
                </TableCell>
                <TableCell>{team.timeboxMin} min</TableCell>
                <TableCell>
                  <Link href={`/teams/${team.id}/board`} className="underline-offset-4 hover:underline">
                    Board
                  </Link>
                </TableCell>
                <TableCell>
                  <Link href={`/teams/${team.id}`} aria-label={`Open ${team.name}`}>
                    <ChevronRightIcon className="size-6" />
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {isSysadmin ? (
        <section className="flex flex-col gap-4 rounded-xl border p-6">
          <h2 className="text-3xl font-semibold tracking-tight">New team</h2>
          <ActionForm action={createTeam} label="New team" className="flex flex-wrap items-end gap-4">
            <Field label="Name" className="min-w-64 flex-1">
              <Input name="name" required maxLength={120} className="h-10 text-base" />
            </Field>
            <Button type="submit" size="lg" className="h-10 text-base">
              Create team
            </Button>
          </ActionForm>
        </section>
      ) : null}
    </section>
  );
}
