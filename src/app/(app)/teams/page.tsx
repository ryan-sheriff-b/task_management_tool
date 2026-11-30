import Link from "next/link";
import { ArrowRightIcon, ClockIcon, UsersIcon } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/dash/empty-state";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";
import { getProfile } from "@/lib/auth/guards";
import { DataError } from "@/lib/data/projects";
import { listTeams, type TeamSummary } from "@/lib/data/teams";
import { createTeam } from "./actions";
import { SubmitButton } from "@/components/submit-button";

// Team list (FR-TEAM-01). Team Board and Standup Mode are linked from each card.

export default async function TeamsPage() {
  const profile = await getProfile();
  const isSysadmin = profile.global_role === "system_admin";

  let teams: TeamSummary[];
  try {
    teams = await listTeams();
  } catch (error) {
    if (error instanceof DataError) {
      return <p className="text-sm text-ink">{error.message} Please refresh.</p>;
    }
    throw error;
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Teams" subtitle="Teams you belong to or lead." />

      {teams.length === 0 ? (
        <Panel title="No teams yet">
          <EmptyState
            title="You are not in a team yet."
            body="Ask a system administrator to add you to a team."
          />
        </Panel>
      ) : (
        <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {teams.map((team) => (
            <li key={team.id} className="surface surface-hover flex min-w-0 flex-col gap-5 p-6">
              <div className="flex items-start justify-between gap-3">
                <h2 className="min-w-0 text-[15px] leading-snug font-semibold tracking-[-0.01em] text-ink">
                  <Link href={`/teams/${team.id}`} className="underline-offset-4 hover:underline">
                    {team.name}
                  </Link>
                </h2>
                <Link
                  href={`/teams/${team.id}`}
                  aria-label={`Open ${team.name}`}
                  className="inline-grid size-7 shrink-0 place-items-center rounded-lg text-ink-3 transition-colors hover:bg-control-hover hover:text-ink"
                >
                  <ArrowRightIcon aria-hidden="true" className="size-4" />
                </Link>
              </div>

              <dl className="grid grid-cols-2 gap-4 text-[13px]">
                <div className="flex min-w-0 flex-col gap-1">
                  <dt className="label-caps">Standup</dt>
                  <dd className="num flex items-center gap-1.5 text-ink">
                    <ClockIcon aria-hidden="true" className="size-3.5 text-ink-3" />
                    {team.standupTime}
                  </dd>
                  <dd className="truncate text-xs text-ink-3">{team.timezone}</dd>
                </div>
                <div className="flex min-w-0 flex-col gap-1">
                  <dt className="label-caps">Timebox</dt>
                  <dd className="num text-ink">{team.timeboxMin} min</dd>
                </div>
              </dl>

              <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border pt-4">
                <Link href={`/teams/${team.id}/board`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                  <UsersIcon aria-hidden="true" />
                  Team Board
                </Link>
                <Link href={`/teams/${team.id}`} className={buttonVariants({ variant: "ghost", size: "sm", className: "text-ink-2" })}>
                  Settings
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}

      {isSysadmin ? (
        <Panel title="New team" subtitle="System administrators create teams, then add leads and members.">
          <ActionForm action={createTeam} label="New team" className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <Field label="Name">
              <Input name="name" required maxLength={120} />
            </Field>
            <SubmitButton>Create team</SubmitButton>
          </ActionForm>
        </Panel>
      ) : null}
    </div>
  );
}
