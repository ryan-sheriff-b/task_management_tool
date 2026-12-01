import "server-only";
import Link from "next/link";
import { forbidden } from "next/navigation";
import { AvailabilityDetail } from "@/components/dash/availability-detail";
import { PageHeader } from "@/components/dash/page-header";
import type { StageNumber } from "@/components/dash/stage-badge";
import { buttonVariants } from "@/components/ui/button";
import { StandupRunner, type StandupCard } from "@/components/standup/standup-runner";
import { getAvailability } from "@/lib/data/availability";
import { listDailyUpdates, listOpenBlockersForItems, listOpenItemsForUsers } from "@/lib/data/items";
import type { StandupSession } from "@/lib/data/standups";
import { listFullDayLeave } from "@/lib/data/standups";
import { getTeam, listTeamLeads, listTeamMembers, type TeamSummary } from "@/lib/data/teams";
import { getViewer } from "@/lib/data/viewer";
import { BAND_LABEL, effectiveRemaining, roundHours, roundPct } from "@/lib/domain/availability";
import { todayIn } from "@/lib/domain/dates";
import { blockerAgeDays, daysInStage } from "@/lib/domain/flags";

// S3 Standup Mode (FR-STD-01..05, 07) – shared by the single-team route
// (/teams/<id>/standup/<sid>) and the cross-team route (/standup/<sid>). The server gathers each
// member's card; the client runs timers, attendance and the parking lot, and persists progress.

/** Longest timebox for a cross-team standup, however many teams it covers. */
const MAX_TIMEBOX_MIN = 60;

type Member = { userId: string; name: string; teamLabel?: string };

export async function StandupScreen({ session }: { session: StandupSession }) {
  const viewer = await getViewer();
  const multi = session.teamId === null;
  const teamIds = multi ? session.teamIds : [session.teamId!];

  // RLS returns only teams the viewer may see; a session none of whose teams are visible is denied.
  const teams = (await Promise.all(teamIds.map((id) => getTeam(id)))).filter((t): t is TeamSummary => t !== null);
  if (teams.length === 0) forbidden();

  const rosters = await Promise.all(
    teams.map(async (team) => {
      const [leads, members] = await Promise.all([listTeamLeads(team.id), listTeamMembers(team.id)]);
      return { team, leads, members };
    }),
  );

  // Single team: optionally one lead's members. Cross-team: everyone, each person once, with
  // the team(s) and lead they belong to.
  const members: Member[] = [];
  const seen = new Map<string, Member>();
  for (const { team, leads, members: teamMembers } of rosters) {
    const leadName = (id: string | null) => (id ? (leads.find((l) => l.userId === id)?.name ?? null) : null);
    const filtered = !multi && session.leadId ? teamMembers.filter((m) => m.leadId === session.leadId) : teamMembers;
    for (const m of filtered) {
      const label = `${team.name}${leadName(m.leadId) ? ` · ${leadName(m.leadId)}` : ""}`;
      const existing = seen.get(m.userId);
      if (existing) {
        existing.teamLabel = existing.teamLabel ? `${existing.teamLabel}; ${label}` : label;
        continue;
      }
      const member: Member = { userId: m.userId, name: m.name, teamLabel: multi ? label : undefined };
      seen.set(m.userId, member);
      members.push(member);
    }
  }
  if (multi) members.sort((a, b) => (a.teamLabel ?? "").localeCompare(b.teamLabel ?? "") || a.name.localeCompare(b.name));

  const primary = teams[0];
  const timeZone = primary.timezone;
  const timeboxMin = multi
    ? Math.min(MAX_TIMEBOX_MIN, teams.reduce((sum, t) => sum + t.timeboxMin, 0))
    : primary.timeboxMin;
  const memberIds = members.map((m) => m.userId);
  const today = todayIn(timeZone);

  const [updates, availability, items, onLeaveToday] = await Promise.all([
    listDailyUpdates(memberIds, session.date),
    getAvailability(memberIds, today),
    listOpenItemsForUsers(memberIds),
    listFullDayLeave(memberIds, session.date),
  ]);
  const blockers = await listOpenBlockersForItems(items.filter((i) => i.isBlocked).map((i) => i.id));

  const updateBy = new Map(updates.map((u) => [u.userId, u]));
  const itemById = new Map(items.map((i) => [i.id, i]));
  const leadName = !multi && session.leadId
    ? (rosters[0].leads.find((l) => l.userId === session.leadId)?.name ?? "Unknown")
    : null;

  const cards: StandupCard[] = members.map((m) => {
    const update = updateBy.get(m.userId);
    const picks = update?.todayItemIds ?? [];
    const visiblePicks = picks.map((id) => itemById.get(id)).filter((i) => i !== undefined);
    const a = availability.get(m.userId);
    return {
      userId: m.userId,
      name: m.name,
      teamLabel: m.teamLabel,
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
          daysInStage: daysInStage(i.stageSince, today, timeZone),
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
          ageDays: blockerAgeDays(b.raisedAt, today, timeZone),
        })),
      availability: a ? (
        <AvailabilityDetail title="Availability this week" availability={a.week} size="lg" />
      ) : (
        <p className="text-sm text-ink-3">Availability not available.</p>
      ),
    };
  });

  const teamName = multi
    ? teams.length <= 2
      ? teams.map((t) => t.name).join(" + ")
      : `All teams (${teams.length})`
    : primary.name;
  const summaryTeamName = multi ? `All teams (${teams.length})` : primary.name;
  const backHref = multi ? "/board" : `/teams/${primary.id}/board`;
  const backLabel = multi ? "Back to the board" : "Back to the Team Board";
  const subtitle = multi
    ? `${session.date} · ${teams.map((t) => t.name).join(", ")} · Timebox ${timeboxMin} minutes`
    : `${session.date}${leadName ? ` · ${leadName}'s members` : " · All leads"} · Timebox ${timeboxMin} minutes`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={multi ? "Standup mode · all teams" : "Standup mode"}
        title={multi ? `Standup · ${teamName}` : `Standup – ${primary.name}`}
        subtitle={subtitle}
        actions={
          <Link href={backHref} className={buttonVariants({ variant: "outline" })}>
            {backLabel}
          </Link>
        }
      />
      <StandupRunner
        sessionId={session.id}
        teamName={summaryTeamName}
        backHref={backHref}
        backLabel={backLabel}
        date={session.date}
        leadName={leadName}
        timeboxMin={timeboxMin}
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
