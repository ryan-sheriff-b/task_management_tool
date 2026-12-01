import type React from "react";
import { format, parseISO } from "date-fns";
import { forbidden, notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm } from "@/components/action-form";
import { AutoSubmitSelect } from "@/components/auto-submit-select";
import { ItemPanelFromParams } from "@/components/item-panel/item-panel";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { DataError } from "@/lib/data/projects";
import { listRecentStandups } from "@/lib/data/standups";
import { getTeam, listTeamLeads, listTeamMembers } from "@/lib/data/teams";
import { getViewer } from "@/lib/data/viewer";
import { todayIn } from "@/lib/domain/dates";
import { startStandup } from "../standup/actions";
import { BoardView, resolveWeek, tzShortName, weekOptionsFor, weekText } from "./board-view";

// S2 Team Board for one team (FR-UPD-04, FR-AVL-03, FR-BLK-02, FR-STD-07 lead filter).
// The body is shared with the global board (/board) through BoardView.

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function TeamBoardPage({
  params,
  searchParams,
}: {
  params: Promise<{ teamId: string }>;
  searchParams: SearchParams;
}) {
  const { teamId } = await params;
  const parsedId = z.uuid().safeParse(teamId);
  if (!parsedId.success) notFound();

  const sp = await searchParams;
  const leadParsed = z.uuid().safeParse(first(sp.lead));
  const leadFilter = leadParsed.success ? leadParsed.data : null;
  const itemParsed = z.uuid().safeParse(first(sp.item));
  const openItem = itemParsed.success ? itemParsed.data : null;

  // Load inside try (DataError → friendly message); build JSX outside it.
  let board: React.ReactNode;
  let failure: string | null = null;
  try {
    board = await Board({ teamId: parsedId.data, leadFilter, weekRaw: first(sp.week), openItem });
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

async function Board({
  teamId,
  leadFilter,
  weekRaw,
  openItem,
}: {
  teamId: string;
  leadFilter: string | null;
  weekRaw: string | undefined;
  openItem: string | null;
}) {
  const [viewer, team] = await Promise.all([getViewer(), getTeam(teamId)]);
  if (!team) forbidden();

  const [leads, allMembers, sessions] = await Promise.all([
    listTeamLeads(teamId),
    listTeamMembers(teamId),
    listRecentStandups(teamId, 5),
  ]);
  const members = leadFilter ? allMembers.filter((m) => m.leadId === leadFilter) : allMembers;
  const today = todayIn(team.timezone);
  const { week, currentWeek, isCurrentWeek } = resolveWeek(weekRaw, today);

  const linkParams: Record<string, string> = {};
  if (leadFilter) linkParams.lead = leadFilter;
  if (!isCurrentWeek) linkParams.week = week.from;

  const canStart = viewer.isSysadmin || viewer.ledTeamIds.has(teamId);
  const leadName = leadFilter ? leads.find((l) => l.userId === leadFilter)?.name : null;
  const memberCount = (leadId: string | null) =>
    leadId ? allMembers.filter((m) => m.leadId === leadId).length : allMembers.length;
  const boardPath = `/teams/${teamId}/board`;

  const headerActions = (
    <>
      <form method="get" action={boardPath} aria-label="Board filters" className="flex flex-wrap items-center gap-2">
        {openItem ? <input type="hidden" name="item" value={openItem} /> : null}
        <label className="flex items-center gap-2 text-[13px] text-ink-3">
          Lead
          <AutoSubmitSelect name="lead" defaultValue={leadFilter ?? ""} className="h-9 w-56">
            <option value="">All leads · {memberCount(null)} members</option>
            {leads.map((l) => (
              <option key={l.userId} value={l.userId}>
                {l.name} · {memberCount(l.userId)} member{memberCount(l.userId) === 1 ? "" : "s"}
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
      {canStart ? (
        <ActionForm action={startStandup} label="Start standup" className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="teamId" value={teamId} />
          <input type="hidden" name="leadId" value={leadFilter ?? ""} />
          <SubmitButton size="lg">Start standup</SubmitButton>
        </ActionForm>
      ) : null}
    </>
  );

  return (
    <BoardView
      eyebrow={`${format(parseISO(today), "EEEE, d MMM yyyy")} · Standup ${team.standupTime} ${tzShortName(team.timezone)} · ${team.timeboxMin} min`}
      title={team.name}
      headerActions={headerActions}
      timezone={team.timezone}
      today={today}
      week={week}
      members={members.map((m) => ({ userId: m.userId, name: m.name, teams: [{ id: team.id, name: team.name }] }))}
      basePath={boardPath}
      linkParams={linkParams}
      sessions={sessions.map((s) => ({
        id: s.id,
        href: `/teams/${teamId}/standup/${s.id}`,
        date: s.date,
        label: s.leadId ? `Lead: ${leads.find((l) => l.userId === s.leadId)?.name ?? "Unknown"}` : "All leads",
        ended: s.endedAt !== null,
      }))}
      showTeams={false}
      emptyLabel={`No members${leadName ? ` for ${leadName}` : ""}.`}
    />
  );
}
