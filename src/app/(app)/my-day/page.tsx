import { format, parseISO } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { BucketList } from "@/components/bucket/bucket-list";
import { ItemPanelFromParams } from "@/components/item-panel/item-panel";
import { NonProjectTime } from "@/components/my-day/non-project-time";
import { OpenBlockers } from "@/components/my-day/open-blockers";
import { STATUS_LABEL, STATUS_TONE, UpdateForm } from "@/components/my-day/update-form";
import { AvailabilityDetail } from "@/components/dash/availability-detail";
import { formatHours, toneForBand } from "@/components/dash/availability-bar";
import { EmptyState } from "@/components/dash/empty-state";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";
import { Pill } from "@/components/dash/pill";
import { StatTile } from "@/components/dash/stat-tile";
import { getAvailability } from "@/lib/data/availability";
import {
  getPreviousUpdate,
  listDailyUpdates,
  listNonProjectTime,
  listOpenBlockersForItems,
  listOpenItemsFor,
} from "@/lib/data/items";
import { DataError } from "@/lib/data/projects";
import { canEditItem, getViewer } from "@/lib/data/viewer";
import { BAND_LABEL, roundPct } from "@/lib/domain/availability";
import { todayIn } from "@/lib/domain/dates";
import { blockerAgeDays } from "@/lib/domain/flags";
import { minutesUntilTimeToday, standupCountdownLabel, workWeekOf } from "@/lib/domain/working-days";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { getMyTeam } from "./my-team";

// S1 My Day (FR-UPD-01/03, FR-ITEM-02, FR-BKT-01..04, FR-AVL-01/02, FR-BLK-01).

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function MyDayPage({ searchParams }: { searchParams: SearchParams }) {
  try {
    return await MyDay({ searchParams });
  } catch (error) {
    if (error instanceof DataError) {
      return <p className="text-sm text-ink">{error.message} Please refresh.</p>;
    }
    throw error;
  }
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

async function MyDay({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const viewer = await getViewer();
  const today = todayIn(viewer.timezone);
  const week = workWeekOf(today);
  const firstName = viewer.name.split(" ")[0] || viewer.name;
  const hour = new TZDate(new Date(), viewer.timezone).getHours();
  const dayPart = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";

  const [items, updates, previous, availability, nonProject, team] = await Promise.all([
    listOpenItemsFor(viewer.userId),
    listDailyUpdates([viewer.userId], today),
    getPreviousUpdate(viewer.userId, today),
    getAvailability([viewer.userId], today),
    listNonProjectTime(viewer.userId, week.from),
    getMyTeam(viewer.userId),
  ]);

  // "Standup at 10:00 IST (in 25 min)" in the team's time zone; left out when there is no team.
  const countdown = team ? standupCountdownLabel(minutesUntilTimeToday(team.standupTime, team.timezone)) : null;
  const tzShort = team
    ? (new Intl.DateTimeFormat("en-IN", { timeZone: team.timezone, timeZoneName: "short" })
        .formatToParts(new Date())
        .find((p) => p.type === "timeZoneName")?.value ?? team.timezone)
    : "";
  const eyebrow = [
    format(parseISO(today), "EEEE, d MMM yyyy"),
    team ? `Standup at ${team.standupTime} ${tzShort}${countdown ? ` (${countdown})` : ""}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  // Bucket project filter (?project=<id>), limited to projects present in the bucket.
  const projects = [...new Map(items.map((i) => [i.projectId, `${i.projectKey} · ${i.projectName}`])).entries()].sort(
    (a, b) => a[1].localeCompare(b[1]),
  );
  const projectParam = first(sp.project);
  const projectFilter = projects.some(([id]) => id === projectParam) ? projectParam! : null;
  const bucketItems = projectFilter ? items.filter((i) => i.projectId === projectFilter) : items;
  const itemParam = first(sp.item);
  const itemQuery = (id: string) => `?${projectFilter ? `project=${projectFilter}&` : ""}item=${id}`;
  const blockers = await listOpenBlockersForItems(items.map((i) => i.id));
  const todayUpdate = updates[0] ?? null;
  const titleById = new Map(items.map((i) => [i.id, `${i.key} ${i.title}`]));
  const previousPickTitles = (previous?.todayItemIds ?? [])
    .map((id) => titleById.get(id))
    .filter((t): t is string => Boolean(t));
  const mine = availability.get(viewer.userId);
  const projectCount = new Set(items.map((i) => i.projectId)).size;
  const olderBlockers = blockers.filter((b) => blockerAgeDays(b.raisedAt, today, viewer.timezone) >= 1).length;
  const weekPct = mine ? roundPct(mine.week.utilisationPct) : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={eyebrow}
        title={`Good ${dayPart}, ${firstName}`}
        subtitle={
          todayUpdate
            ? "Your update for today is posted. You can change it until the end of the day."
            : "You have not posted today's update yet."
        }
      />

      <section aria-label="Key metrics" className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Open items"
          value={items.length}
          meta={`Across ${projectCount} project${projectCount === 1 ? "" : "s"}`}
        />
        <StatTile
          label="Hours free this week"
          value={mine ? formatHours(mine.week.free) : "–"}
          unit={mine ? "h" : undefined}
          meta={mine ? `${formatHours(mine.week.capacity)} h capacity` : "No capacity data yet"}
          note={
            mine
              ? {
                  tone: toneForBand(mine.week.band),
                  text: `${BAND_LABEL[mine.week.band]} · ${weekPct === null ? "" : `${weekPct}% used`}`,
                }
              : undefined
          }
        />
        <StatTile
          label="Open blockers"
          value={blockers.length}
          meta={blockers.length === 0 ? "Nothing waiting on anyone" : "Raised from the item panel"}
          note={
            olderBlockers > 0
              ? { tone: "critical", text: `${olderBlockers} older than 1 working day` }
              : undefined
          }
        />
        <StatTile
          label="Today's update"
          value={
            todayUpdate ? (
              <Pill tone={STATUS_TONE[todayUpdate.status]}>Posted · {STATUS_LABEL[todayUpdate.status]}</Pill>
            ) : (
              <Pill tone="muted">Not posted</Pill>
            )
          }
          meta={todayUpdate ? "You can change it until the end of the day" : "Post it before the standup"}
        />
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
        <Panel
          title="My bucket"
          subtitle="Your open items, grouped by SDLC stage"
          actions={
            projects.length > 1 ? (
              <form method="get" action="/my-day" aria-label="Filter bucket by project" className="flex items-center gap-1.5">
                {itemParam ? <input type="hidden" name="item" value={itemParam} /> : null}
                <NativeSelect name="project" defaultValue={projectFilter ?? ""} aria-label="Project" className="h-8 w-44 text-xs">
                  <option value="">All projects</option>
                  {projects.map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </NativeSelect>
                <Button type="submit" variant="outline" size="sm">
                  Show
                </Button>
              </form>
            ) : null
          }
        >
          <BucketList
            items={bucketItems}
            today={today}
            timeZone={viewer.timezone}
            canEdit={(item) => canEditItem(viewer, item)}
            itemHref={(item) => itemQuery(item.id)}
            emptyText={projectFilter ? "No open items in this project." : "No open items are assigned to you."}
          />
        </Panel>

        <div className="flex flex-col gap-6">
          <Panel title="Availability" subtitle="Capacity against the remaining hours of your items">
            {mine ? (
              <div className="flex flex-col gap-5">
                <AvailabilityDetail title="Today" availability={mine.day} />
                <div className="border-t border-border pt-5">
                  <AvailabilityDetail title="This week" availability={mine.week} showProjects />
                </div>
              </div>
            ) : (
              <EmptyState title="No availability data yet." />
            )}
          </Panel>

          <Panel
            title="Today's update"
            subtitle={todayUpdate ? "Posted. Edit and save to change it." : "Pick what you will work on today"}
          >
            <UpdateForm items={items} todayUpdate={todayUpdate} previousPickTitles={previousPickTitles} />
          </Panel>

          <Panel title="My open blockers" subtitle="Working days are counted from the day you raised them">
            <OpenBlockers blockers={blockers} today={today} timeZone={viewer.timezone} />
          </Panel>

          <Panel title="Non-project time" subtitle="Training, pre-sales, meetings and interviews reduce your project capacity">
            <NonProjectTime entries={nonProject} />
          </Panel>
        </div>
      </div>

      <ItemPanelFromParams searchParams={searchParams} />
    </div>
  );
}
