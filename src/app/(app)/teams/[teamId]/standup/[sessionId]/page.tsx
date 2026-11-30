import type React from "react";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { z } from "zod";
import { AvailabilityDetail } from "@/components/dash/availability-detail";
import { PageHeader } from "@/components/dash/page-header";
import { buttonVariants } from "@/components/ui/button";
import type { StageNumber } from "@/components/dash/stage-badge";
import { ItemPanelFromParams } from "@/components/item-panel/item-panel";
import { StandupRunner, type StandupCard } from "@/components/standup/standup-runner";
import { getAvailability } from "@/lib/data/availability";
import { listDailyUpdates, listOpenBlockersForItems, listOpenItemsForUsers } from "@/lib/data/items";
import { DataError } from "@/lib/data/projects";
import { getStandupSession, listFullDayLeave } from "@/lib/data/standups";
import { getTeam, listTeamLeads, listTeamMembers } from "@/lib/data/teams";
import { getViewer } from "@/lib/data/viewer";
import { todayIn } from "@/lib/domain/dates";
import { BAND_LABEL, effectiveRemaining, roundHours, roundPct } from "@/lib/domain/availability";
import { blockerAgeDays, daysInStage } from "@/lib/domain/flags";

// S3 Standup Mode (FR-STD-01..05, 07). The server gathers each member's card; the client runs
// timers, attendance and the parking lot, and persists progress (block 6).

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function StandupPage({
  params,
  searchParams,
}: {
  params: Promise<{ teamId: string; sessionId: string }>;
  searchParams: SearchParams;
}) {
  const { teamId, sessionId } = await params;
  const ids = z.object({ teamId: z.uuid(), sessionId: z.uuid() }).safeParse({ teamId, sessionId });
  if (!ids.success) notFound();

  // Load inside try (DataError → friendly message); build JSX outside it.
  let content: React.ReactNode;
  let failure: string | null = null;
  try {
    content = await Standup(ids.data);
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    failure = error.message;
  }
  if (failure !== null) {
    return <p className="text-sm text-ink">{failure} Please refresh.</p>;
  }
  return (
    <>
      {content}
      <ItemPanelFromParams searchParams={searchParams} />
    </>
  );
}

async function Standup({ teamId, sessionId }: { teamId: string; sessionId: string }) {
  const [viewer, session, team] = await Promise.all([getViewer(), getStandupSession(sessionId), getTeam(teamId)]);
  if (!session || !team || session.teamId !== teamId) forbidden();

  const [leads, allMembers] = await Promise.all([listTeamLeads(teamId), listTeamMembers(teamId)]);
  const members = session.leadId ? allMembers.filter((m) => m.leadId === session.leadId) : allMembers;
  const memberIds = members.map((m) => m.userId);
  const today = todayIn(team.timezone);

  const [updates, availability, items, onLeaveToday] = await Promise.all([
    listDailyUpdates(memberIds, session.date),
    getAvailability(memberIds, today),
    listOpenItemsForUsers(memberIds),
    listFullDayLeave(memberIds, session.date),
  ]);
  const blockers = await listOpenBlockersForItems(items.filter((i) => i.isBlocked).map((i) => i.id));

  const updateBy = new Map(updates.map((u) => [u.userId, u]));
  const itemById = new Map(items.map((i) => [i.id, i]));
  const leadName = session.leadId ? (leads.find((l) => l.userId === session.leadId)?.name ?? "Unknown") : null;

  const cards: StandupCard[] = members.map((m) => {
    const update = updateBy.get(m.userId);
    const picks = update?.todayItemIds ?? [];
    const visiblePicks = picks.map((id) => itemById.get(id)).filter((i) => i !== undefined);
    const a = availability.get(m.userId);
    return {
      userId: m.userId,
      name: m.name,
      status: update?.status ?? "no_update",
      // Skipped in the running order: today's update says on leave, or a full day of leave is recorded.
      onLeave: update?.status === "on_leave" || onLeaveToday.has(m.userId),
      yesterday: update?.yesterday ?? "",
      blockersText: update?.blockersText ?? "",
      todayItems: visiblePicks.map((i) => ({ id: i.id, key: i.key, title: i.title, stage: i.stage as StageNumber })),
      hiddenTodayCount: picks.length - visiblePicks.length,
      openItems: items
        .filter((i) => i.assigneeId === m.userId)
        .map((i) => ({
          id: i.id,
          key: i.key,
          title: i.title,
          stage: i.stage as StageNumber,
          hoursLeft: roundHours(
            effectiveRemaining({ remainingH: i.remainingH, estimateH: i.estimateH, defaultEstimateH: i.defaultEstimateH })
              .hours,
          ),
          dueDate: i.dueDate,
          daysInStage: daysInStage(i.stageSince, today, team.timezone),
          overdue: i.dueDate !== null && i.dueDate < today,
        })),
      week: a
        ? {
            load: roundHours(a.week.load),
            capacity: roundHours(a.week.capacity),
            free: roundHours(a.week.free),
            pctLabel: Number.isFinite(a.week.utilisationPct) ? `${roundPct(a.week.utilisationPct)}%` : "No capacity",
            overCapacity: a.week.utilisationPct > 100,
            bandLabel: BAND_LABEL[a.week.band],
            band: a.week.band,
          }
        : null,
      blockers: blockers
        .filter((b) => b.assigneeId === m.userId)
        .map((b) => ({
          id: b.id,
          itemId: b.workItemId,
          itemKey: b.itemKey,
          description: b.description,
          ageDays: blockerAgeDays(b.raisedAt, today, team.timezone),
        })),
      availability: a ? (
        <AvailabilityDetail title="Availability this week" availability={a.week} size="lg" />
      ) : (
        <p className="text-sm text-ink-3">Availability not available.</p>
      ),
    };
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Standup mode"
        title={`Standup – ${team.name}`}
        subtitle={`${session.date}${leadName ? ` · ${leadName}'s members` : " · All leads"} · Timebox ${team.timeboxMin} minutes`}
        actions={
          <Link href={`/teams/${teamId}/board`} className={buttonVariants({ variant: "outline" })}>
            Back to the Team Board
          </Link>
        }
      />
      <StandupRunner
        sessionId={session.id}
        teamId={teamId}
        teamName={team.name}
        date={session.date}
        leadName={leadName}
        timeboxMin={team.timeboxMin}
        startedAt={session.startedAt}
        endedAt={session.endedAt}
        savedSummary={session.summary}
        attendance={session.attendance}
        perPersonSecs={session.perPersonSecs}
        parkingLot={session.parkingLot}
        canControl={viewer.userId === session.createdBy}
        cards={cards}
      />
    </div>
  );
}
