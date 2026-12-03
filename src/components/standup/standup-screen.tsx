import "server-only";
import Link from "next/link";
import { forbidden } from "next/navigation";
import { AvailabilityDetail } from "@/components/dash/availability-detail";
import { PageHeader } from "@/components/dash/page-header";
import { buttonVariants } from "@/components/ui/button";
import { StandupRunner, type StandupCard } from "@/components/standup/standup-runner";
import { DeleteStandupButton } from "@/components/standup/delete-standup-button";
import { getAvailability, getPlannedCap } from "@/lib/data/availability";
import { listDailyUpdates, listOpenBlockersForItems, listOpenItemsForUsers, resolveTaskKeys } from "@/lib/data/items";
import { extractMentionKeys } from "@/lib/domain/mentions";
import type { ItemStatus } from "@/lib/domain/stages";
import type { StandupSession } from "@/lib/data/standups";
import { listFullDayLeave } from "@/lib/data/standups";
import { DataError } from "@/lib/data/projects";
import { createClient } from "@/lib/supabase/server";
import { canEditItem, getViewer } from "@/lib/data/viewer";
import { BAND_LABEL, effectiveRemaining, roundHours, roundPct, type Availability } from "@/lib/domain/availability";
import { COMPANY_TIME_ZONE, companyToday } from "@/lib/domain/dates";
import { blockerAgeDays, daysInStage } from "@/lib/domain/flags";
import { getHolidaySet } from "@/lib/data/holidays";

// S3 Standup Mode (FR-STD-01..05, 07) for /standup/<sid>. A session covers one project (its
// members) or everyone (people on at least one project; system admins). The server gathers each
// member's card; the client runs timers, attendance and the parking lot, and persists progress.

/** Longest timebox for a standup with everyone, however many projects it covers. */
const MAX_TIMEBOX_MIN = 60;

type Member = { userId: string; name: string; teamLabel?: string };
type ProjectInfo = { id: string; key: string; name: string; timeboxMin: number; timezone: string };

/** A member card without its rendered availability (added by the view). */
type CardData = Omit<StandupCard, "availability"> & { weekAvailability: Availability | null };

/** Everything Standup Mode needs, as plain data (no JSX), so pages can load it inside try/catch. */
export type StandupScreenData = {
  session: StandupSession;
  cards: CardData[];
  title: string;
  summaryName: string;
  subtitle: string;
  everyone: boolean;
  deleteLabel: string;
  timeboxMin: number;
  canControl: boolean;
  canDelete: boolean;
};

/**
 * Loads Standup Mode for a session (members, updates, availability, items, blockers). Throws
 * DataError when something cannot be loaded and calls forbidden() for a session the viewer may
 * not see. Pure data: render it with <StandupScreenView data={…} />.
 */
export async function loadStandupScreen(session: StandupSession): Promise<StandupScreenData> {
  const viewer = await getViewer();
  const supabase = await createClient();
  const everyone = session.projectId === null;

  // Memberships (RLS-visible) of the covered project, or of every project for "everyone".
  const membershipQuery = supabase
    .from("project_members")
    .select("user_id, project_id, profiles(name, archived_at), projects(key, name, timebox_min, timezone, archived_at)");
  const { data: rows, error } = everyone
    ? await membershipQuery
    : await membershipQuery.eq("project_id", session.projectId!);
  if (error) {
    console.error("[standup] members failed", { code: error.code });
    throw new DataError("Could not load the standup members.");
  }

  const projects = new Map<string, ProjectInfo>();
  const byUser = new Map<string, { name: string; keys: string[] }>();
  for (const r of rows ?? []) {
    const pr = r.projects as { key: string; name: string; timebox_min: number; timezone: string; archived_at: string | null } | null;
    const person = r.profiles as { name: string; archived_at: string | null } | null;
    const name = person?.name;
    if (!pr || !name) continue;
    // The everyone standup covers active projects and people only (archive, migration 0023).
    if (everyone && (pr.archived_at || person?.archived_at)) continue;
    projects.set(r.project_id, { id: r.project_id, key: pr.key, name: pr.name, timeboxMin: pr.timebox_min, timezone: pr.timezone });
    const entry = byUser.get(r.user_id) ?? { name, keys: [] };
    entry.keys.push(pr.key);
    byUser.set(r.user_id, entry);
  }

  // A project session the viewer cannot see (no visible project row) is denied.
  const project = everyone ? null : (projects.get(session.projectId!) ?? null);
  if (!everyone && !project) {
    const { data: own } = await supabase
      .from("projects")
      .select("id, key, name, timebox_min, timezone")
      .eq("id", session.projectId!)
      .maybeSingle();
    if (!own) forbidden();
    projects.set(own.id, { id: own.id, key: own.key, name: own.name, timeboxMin: own.timebox_min, timezone: own.timezone });
  }
  const primary = everyone ? null : projects.get(session.projectId!)!;

  const members: Member[] = [...byUser.entries()]
    .map(([userId, m]) => ({
      userId,
      name: m.name,
      teamLabel: everyone ? [...new Set(m.keys)].sort().join(" · ") : undefined,
    }))
    .sort((a, b) => (everyone ? (a.teamLabel ?? "").localeCompare(b.teamLabel ?? "") : 0) || a.name.localeCompare(b.name));

  // Business dates are counted in the company time zone (migration 0026).
  const timeZone = COMPANY_TIME_ZONE;
  const timeboxMin = primary
    ? primary.timeboxMin
    : Math.min(MAX_TIMEBOX_MIN, [...projects.values()].reduce((sum, p) => sum + p.timeboxMin, 0) || 15);
  const memberIds = members.map((m) => m.userId);
  const today = companyToday();

  const [updates, availability, items, onLeaveToday, capPct, holidays] = await Promise.all([
    listDailyUpdates(memberIds, session.date),
    getAvailability(memberIds, today),
    listOpenItemsForUsers(memberIds),
    listFullDayLeave(memberIds, session.date),
    getPlannedCap(),
    getHolidaySet(),
  ]);
  const blockers = await listOpenBlockersForItems(items.filter((i) => i.isBlocked).map((i) => i.id));

  const updateBy = new Map(updates.map((u) => [u.userId, u]));
  // Tasks mentioned as @KEY in any update (Yesterday, Today, Blockers), resolved once; RLS hides
  // tasks the viewer cannot see, and those mentions stay plain text.
  const mentioned = await resolveTaskKeys(
    updates.flatMap((u) => [u.yesterday, u.todayText, u.blockersText].flatMap((t) => extractMentionKeys(t))),
  );
  const mentionsFor = (u: (typeof updates)[number] | undefined) =>
    Object.fromEntries(
      (u ? [u.yesterday, u.todayText, u.blockersText].flatMap((t) => extractMentionKeys(t)) : [])
        .map((key) => [key, mentioned.get(key)] as const)
        .filter((e): e is readonly [string, { id: string; title: string; status: ItemStatus }] => e[1] !== undefined),
    );
  const itemById = new Map(items.map((i) => [i.id, i]));

  const cards: CardData[] = members.map((m) => {
    const update = updateBy.get(m.userId);
    const picks = update?.todayItemIds ?? [];
    const visiblePicks = picks.map((id) => itemById.get(id)).filter((i) => i !== undefined);
    const a = availability.get(m.userId);
    return {
      userId: m.userId,
      name: m.name,
      // Project keys with planned hours this week, and the planned % (allocation % was removed).
      teamLabel: a
        ? [
            a.week.byProject.map((p) => `${p.label} ${roundHours(p.load)} h`).join(" · ") || m.teamLabel,
            Number.isFinite(a.week.utilisationPct) ? `${roundPct(a.week.utilisationPct)}% planned` : null,
          ]
            .filter(Boolean)
            .join(" · ")
        : m.teamLabel,
      status: update?.status ?? "no_update",
      // Skipped in the running order: today's update says on leave, or a full day of leave is recorded.
      onLeave: update?.status === "on_leave" || onLeaveToday.has(m.userId),
      yesterday: update?.yesterday ?? "",
      todayText: update?.todayText ?? "",
      blockersText: update?.blockersText ?? "",
      mentions: mentionsFor(update),
      todayItems: visiblePicks.map((i) => ({ id: i.id, key: i.key, title: i.title, stage: i.stage, status: i.status })),
      hiddenTodayCount: picks.length - visiblePicks.length,
      openItems: items
        .filter((i) => i.assigneeId === m.userId)
        .map((i) => ({
          id: i.id,
          key: i.key,
          title: i.title,
          stage: i.stage,
          status: i.status,
          canEdit: canEditItem(viewer, i),
          hoursLeft: roundHours(
            effectiveRemaining({ remainingH: i.remainingH, estimateH: i.estimateH, defaultEstimateH: i.defaultEstimateH })
              .hours,
          ),
          dueDate: i.dueDate,
          daysInStage: daysInStage(i.stageSince, today, timeZone, holidays),
          overdue: i.dueDate !== null && i.dueDate < today,
        })),
      week: a
        ? {
            load: roundHours(a.week.load),
            capacity: roundHours(a.week.capacity),
            free: roundHours(a.week.free),
            pctLabel: Number.isFinite(a.week.utilisationPct) ? `${roundPct(a.week.utilisationPct)}%` : "No capacity",
            overCapacity: a.week.utilisationPct > capPct,
            limitH: roundHours((a.week.capacity * capPct) / 100),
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
          ageDays: blockerAgeDays(b.raisedAt, today, timeZone, holidays),
        })),
      weekAvailability: a ? a.week : null,
    };
  });

  const title = primary ? `Standup · ${primary.key} ${primary.name}` : "Standup · Everyone";
  const summaryName = primary ? `${primary.key} ${primary.name}` : `Everyone (${projects.size} projects)`;
  const subtitle = `${session.date} · ${members.length} people${everyone ? ` across ${projects.size} projects` : ""} · Timebox ${timeboxMin} minutes`;

  return {
    session,
    cards,
    title,
    summaryName,
    subtitle,
    everyone,
    deleteLabel: `${session.date} · ${primary ? `${primary.key} ${primary.name}` : "Everyone"}`,
    timeboxMin,
    canControl: viewer.userId === session.createdBy,
    canDelete: viewer.isSysadmin,
  };
}

const BACK_HREF = "/board";
const BACK_LABEL = "Back to the Team Board";

/** Standup Mode screen, built from loadStandupScreen's data. */
export function StandupScreenView({ data }: { data: StandupScreenData }) {
  const { session } = data;
  const cards: StandupCard[] = data.cards.map(({ weekAvailability, ...card }) => ({
    ...card,
    availability: weekAvailability ? (
      <AvailabilityDetail title="Availability this week" availability={weekAvailability} size="lg" />
    ) : (
      <p className="text-sm text-ink-3">Availability not available.</p>
    ),
  }));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={data.everyone ? "Standup mode · everyone" : "Standup mode"}
        title={data.title}
        subtitle={data.subtitle}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {data.canDelete ? (
              <DeleteStandupButton sessionId={session.id} label={data.deleteLabel} redirectTo={BACK_HREF} size="sm" />
            ) : null}
            <Link href={BACK_HREF} className={buttonVariants({ variant: "outline" })}>
              {BACK_LABEL}
            </Link>
          </div>
        }
      />
      <StandupRunner
        sessionId={session.id}
        teamName={data.summaryName}
        backHref={BACK_HREF}
        backLabel={BACK_LABEL}
        date={session.date}
        leadName={null}
        timeboxMin={data.timeboxMin}
        startedAt={session.startedAt}
        endedAt={session.endedAt}
        savedSummary={session.summary}
        attendance={session.attendance}
        perPersonSecs={session.perPersonSecs}
        parkingLot={session.parkingLot}
        canControl={data.canControl}
        cards={cards}
      />
    </div>
  );
}
