import type React from "react";
import { format, parseISO } from "date-fns";
import { z } from "zod";
import { ActionForm } from "@/components/action-form";
import { AutoSubmitSelect } from "@/components/auto-submit-select";
import { EmptyState } from "@/components/dash/empty-state";
import { PageHeader } from "@/components/dash/page-header";
import { ItemPanelFromParams } from "@/components/item-panel/item-panel";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { DataError } from "@/lib/data/projects";
import { listRecentGlobalStandups, listRecentStandups } from "@/lib/data/standups";
import { listTeamLeads, listTeamMembers, listTeams, type TeamPerson, type TeamSummary } from "@/lib/data/teams";
import { getViewer } from "@/lib/data/viewer";
import { todayIn } from "@/lib/domain/dates";
import { startStandup } from "../teams/[teamId]/standup/actions";
import {
  BoardView,
  resolveWeek,
  tzShortName,
  weekOptionsFor,
  weekText,
  type BoardMember,
  type BoardSession,
} from "../teams/[teamId]/board/board-view";

// Global Team Board (S2 across teams; FR-UPD-04, FR-AVL-03, FR-BLK-02, FR-STD-07): everyone in
// every team the viewer can see (RLS: teams they belong to or lead; system admins all), with Team,
// Lead and Week filters, and a cross-team standup for leads.

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function GlobalBoardPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const uuidOrNull = (v: string | undefined) => {
    const parsed = z.uuid().safeParse(v);
    return parsed.success ? parsed.data : null;
  };

  let board: React.ReactNode;
  let failure: string | null = null;
  try {
    board = await GlobalBoard({
      teamFilter: uuidOrNull(first(sp.team)),
      leadFilter: uuidOrNull(first(sp.lead)),
      weekRaw: first(sp.week),
      openItem: uuidOrNull(first(sp.item)),
    });
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    failure = error.message;
  }
  if (failure !== null) {
    return <p className="text-sm text-ink">{failure} Please refresh.</p>;
  }
  return (
    <>
      {board}
      <ItemPanelFromParams searchParams={searchParams} />
    </>
  );
}

type TeamData = {
  team: TeamSummary;
  leads: TeamPerson[];
  members: Array<{ userId: string; name: string; leadId: string | null }>;
};

async function GlobalBoard({
  teamFilter,
  leadFilter,
  weekRaw,
  openItem,
}: {
  teamFilter: string | null;
  leadFilter: string | null;
  weekRaw: string | undefined;
  openItem: string | null;
}) {
  const viewer = await getViewer();
  const teams = await listTeams();
  const today = todayIn(viewer.timezone);

  if (teams.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader eyebrow={format(parseISO(today), "EEEE, d MMM yyyy")} title="Team Board" />
        <EmptyState title="You are not in a team yet." body="Ask a system administrator to add you to a team." />
      </div>
    );
  }

  // Leads, members and the latest session of every team, in parallel.
  const [perTeam, globalSessions, latestByTeam] = await Promise.all([
    Promise.all(
      teams.map(async (team): Promise<TeamData> => {
        const [leads, members] = await Promise.all([listTeamLeads(team.id), listTeamMembers(team.id)]);
        return { team, leads, members };
      }),
    ),
    listRecentGlobalStandups(5),
    Promise.all(teams.map((team) => listRecentStandups(team.id, teamFilter === team.id ? 5 : 1))),
  ]);

  // A team filter that is not one of the viewer's teams is ignored.
  const selected = teamFilter ? (perTeam.find((t) => t.team.id === teamFilter) ?? null) : null;
  const scope = selected ? [selected] : perTeam;

  // Leads offered in the Lead filter: those of the selected team, or of every team.
  const leadOptions = new Map<string, string>();
  for (const t of scope) for (const l of t.leads) leadOptions.set(l.userId, l.name);
  const lead = leadFilter && leadOptions.has(leadFilter) ? leadFilter : null;

  // Merge members across teams (a person can be in several teams); apply the lead filter per team.
  const merged = new Map<string, BoardMember>();
  const countFor = (leadId: string | null) => {
    const ids = new Set<string>();
    for (const t of scope) for (const m of t.members) if (!leadId || m.leadId === leadId) ids.add(m.userId);
    return ids.size;
  };
  for (const t of scope) {
    for (const m of t.members) {
      if (lead && m.leadId !== lead) continue;
      const entry = merged.get(m.userId) ?? { userId: m.userId, name: m.name, teams: [] };
      if (!entry.teams.some((x) => x.id === t.team.id)) entry.teams.push({ id: t.team.id, name: t.team.name });
      merged.set(m.userId, entry);
    }
  }
  const members = [...merged.values()];

  // Dates follow the selected team's time zone, otherwise the viewer's.
  const boardToday = selected ? todayIn(selected.team.timezone) : today;
  const { week, currentWeek, isCurrentWeek } = resolveWeek(weekRaw, boardToday);
  const linkParams: Record<string, string> = {};
  if (selected) linkParams.team = selected.team.id;
  if (lead) linkParams.lead = lead;
  if (!isCurrentWeek) linkParams.week = week.from;

  // Eyebrow: date · n teams · standup times (distinct).
  const times = [...new Set(scope.map((t) => `${t.team.standupTime} ${tzShortName(t.team.timezone)}`))];
  const eyebrow = [
    format(parseISO(boardToday), "EEEE, d MMM yyyy"),
    selected ? null : `${scope.length} team${scope.length === 1 ? "" : "s"}`,
    selected
      ? `Standup ${times[0]} · ${selected.team.timeboxMin} min`
      : `Standup${times.length === 1 ? "" : "s"} ${times.join(", ")}`,
  ]
    .filter(Boolean)
    .join(" · ");

  // Start standup: a team the viewer leads (or any team for a system admin), or all teams they lead.
  const ledCount = viewer.isSysadmin ? teams.length : teams.filter((t) => viewer.ledTeamIds.has(t.id)).length;
  const startControl = selected
    ? viewer.isSysadmin || viewer.ledTeamIds.has(selected.team.id)
      ? { teamId: selected.team.id, label: "Start standup", hint: null }
      : null
    : ledCount > 0
      ? {
          teamId: "all",
          label: "Start standup for all teams",
          hint: viewer.isSysadmin ? `Covers all ${ledCount} teams` : `Covers ${ledCount} team${ledCount === 1 ? "" : "s"} you lead`,
        }
      : null;

  // Recent standups: cross-team sessions, then each team's latest (or the selected team's last five).
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const leadName = new Map<string, string>();
  for (const t of perTeam) for (const l of t.leads) leadName.set(l.userId, l.name);
  const sessions: BoardSession[] = [
    ...globalSessions
      .filter((s) => !selected || s.teamIds.includes(selected.team.id))
      .map((s) => ({
        id: s.id,
        href: `/standup/${s.id}`,
        date: s.date,
        label: `All teams (${s.teamIds.length})`,
        ended: s.endedAt !== null,
      })),
    ...latestByTeam
      .flat()
      .filter((s) => s.teamId && (!selected || s.teamId === selected.team.id))
      .map((s) => ({
        id: s.id,
        href: `/teams/${s.teamId}/standup/${s.id}`,
        date: s.date,
        label: `${teamName.get(s.teamId!) ?? "Team"} · ${s.leadId ? `Lead: ${leadName.get(s.leadId) ?? "Unknown"}` : "All leads"}`,
        ended: s.endedAt !== null,
      })),
  ]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 8);

  const headerActions = (
    <>
      <form method="get" action="/board" aria-label="Board filters" className="flex flex-wrap items-center gap-2">
        {openItem ? <input type="hidden" name="item" value={openItem} /> : null}
        <label className="flex items-center gap-2 text-[13px] text-ink-3">
          Team
          <AutoSubmitSelect name="team" defaultValue={selected?.team.id ?? ""} className="h-9 w-52">
            <option value="">
              All teams · {new Set(perTeam.flatMap((t) => t.members.map((m) => m.userId))).size} members
            </option>
            {perTeam.map((t) => (
              <option key={t.team.id} value={t.team.id}>
                {t.team.name} · {t.members.length} member{t.members.length === 1 ? "" : "s"}
              </option>
            ))}
          </AutoSubmitSelect>
        </label>
        <label className="flex items-center gap-2 text-[13px] text-ink-3">
          Lead
          <AutoSubmitSelect name="lead" defaultValue={lead ?? ""} className="h-9 w-52">
            <option value="">All leads · {countFor(null)} members</option>
            {[...leadOptions.entries()]
              .sort((a, b) => a[1].localeCompare(b[1]))
              .map(([id, name]) => (
                <option key={id} value={id}>
                  {name} · {countFor(id)} member{countFor(id) === 1 ? "" : "s"}
                </option>
              ))}
          </AutoSubmitSelect>
        </label>
        <label className="flex items-center gap-2 text-[13px] text-ink-3">
          Week
          <AutoSubmitSelect name="week" defaultValue={week.from} className="h-9 w-44">
            {weekOptionsFor(currentWeek.from, week.from).map((monday) => (
              <option key={monday} value={monday}>
                {weekText(monday)}
                {monday === currentWeek.from ? " (this week)" : ""}
              </option>
            ))}
          </AutoSubmitSelect>
        </label>
        <noscript>
          <Button type="submit" variant="outline" size="sm">
            Apply
          </Button>
        </noscript>
      </form>
      {startControl ? (
        <ActionForm action={startStandup} label={startControl.label} className="flex flex-col items-end gap-1">
          <input type="hidden" name="teamId" value={startControl.teamId} />
          <input type="hidden" name="leadId" value={startControl.teamId === "all" ? "" : (lead ?? "")} />
          <SubmitButton size="lg">{startControl.label}</SubmitButton>
          {startControl.hint ? <span className="text-xs text-ink-3">{startControl.hint}</span> : null}
        </ActionForm>
      ) : null}
    </>
  );

  return (
    <BoardView
      eyebrow={eyebrow}
      title={selected ? selected.team.name : "Team Board"}
      headerActions={headerActions}
      timezone={selected?.team.timezone ?? viewer.timezone}
      today={boardToday}
      week={week}
      members={members}
      basePath="/board"
      linkParams={linkParams}
      sessions={sessions}
      showTeams={!selected}
      emptyLabel={lead ? `No members for ${leadOptions.get(lead)}.` : "No members in these teams."}
    />
  );
}
