import { format, parseISO } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { BucketList } from "@/components/bucket/bucket-list";
import { ItemPanelFromParams } from "@/components/item-panel/item-panel";
import { OpenBlockers } from "@/components/my-day/open-blockers";
import { STATUS_LABEL, STATUS_TONE, UpdateForm } from "@/components/my-day/update-form";
import { WeekAvailability } from "@/components/my-day/week-availability";
import { AutoSubmitSelect } from "@/components/auto-submit-select";
import { AvailabilityDetail } from "@/components/dash/availability-detail";
import { EmptyState } from "@/components/dash/empty-state";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";
import { Pill } from "@/components/dash/pill";
import { Button } from "@/components/ui/button";
import { getAvailability, getPlannedCap } from "@/lib/data/availability";
import {
  listDailyUpdates,
  listMyStageMovesSince,
  listNonProjectTime,
  listOpenBlockersForItems,
  listOpenItemsFor,
  listProjectLabels,
  listMentionableTasks,
} from "@/lib/data/items";
import { DataError, listUpcomingLeave } from "@/lib/data/projects";
import { canEditItem, getViewer } from "@/lib/data/viewer";
import { COMPANY_TIME_ZONE, addDaysIso, companyToday, type IsoDate } from "@/lib/domain/dates";
import { isOpen, stageName } from "@/lib/domain/stages";
import { isWorkingDay, minutesUntilTimeToday, standupCountdownLabel, workWeekOf } from "@/lib/domain/working-days";
import { getMyStandup } from "./my-standup";
import { getHolidaySet } from "@/lib/data/holidays";

// S1 My Day (FR-UPD-01/02/03, FR-ITEM-02, FR-BKT-01..04, FR-AVL-01/02, FR-BLK-01).
// Layout: daily update on the left; week availability and the bucket on the right.

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function MyDayPage({ searchParams }: { searchParams: SearchParams }) {
  // Awaited in the try (not rendered as <MyDay/>) so a DataError is caught; JSX is built after.
  let page: Awaited<ReturnType<typeof MyDay>> | null = null;
  let loadError: string | null = null;
  try {
    page = await MyDay({ searchParams });
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    loadError = error.message;
  }
  if (loadError) {
    return <p className="text-sm text-ink">{loadError} Please refresh.</p>;
  }
  return page;
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** The working day before `date` (Friday for a Monday; company holidays are skipped too). */
function previousWorkingDay(date: IsoDate, holidays: ReadonlySet<IsoDate>): IsoDate {
  let day = addDaysIso(date, -1);
  while (!isWorkingDay(day, holidays)) day = addDaysIso(day, -1);
  return day;
}

/** Start of a calendar date in a time zone, as an ISO timestamp. */
function startOfDayIso(date: IsoDate, timeZone: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new TZDate(y, m - 1, d, 0, 0, 0, 0, timeZone).toISOString();
}

async function MyDay({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const viewer = await getViewer();
  const today = companyToday();
  const week = workWeekOf(today);
  const holidays = await getHolidaySet();
  const previousDay = previousWorkingDay(today, holidays);
  const firstName = viewer.name.split(" ")[0] || viewer.name;
  const hour = new TZDate(new Date(), viewer.timezone).getHours();
  const dayPart = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";

  const [items, updates, availability, nonProject, myLeave, standup, moves, capPct, mentionables] = await Promise.all([
    listOpenItemsFor(viewer.userId),
    listDailyUpdates([viewer.userId], today),
    getAvailability([viewer.userId], today),
    listNonProjectTime(viewer.userId, week.from),
    listUpcomingLeave([viewer.userId], today),
    getMyStandup(viewer.userId),
    listMyStageMovesSince(viewer.userId, startOfDayIso(previousDay, COMPANY_TIME_ZONE)),
    getPlannedCap(),
    // Tasks that can be @mentioned in the update: open, or completed in the last 14 days.
    listMentionableTasks(viewer.userId, startOfDayIso(addDaysIso(today, -14), COMPANY_TIME_ZONE)),
  ]);
  const mine = availability.get(viewer.userId);
  const visibleProjectIds = [
    ...new Set([
      ...items.map((i) => i.projectId),
      ...(mine?.week.byProject.map((p) => p.projectId).filter((id): id is string => id !== null) ?? []),
    ]),
  ];
  const [blockers, projectInfo] = await Promise.all([
    listOpenBlockersForItems(items.map((i) => i.id)),
    listProjectLabels(visibleProjectIds),
  ]);

  // "Standup at 10:00 IST (in 25 min)" from your first project; left out when you are on no project.
  const countdown = standup ? standupCountdownLabel(minutesUntilTimeToday(standup.standupTime, standup.timezone)) : null;
  const tzShort = standup
    ? (new Intl.DateTimeFormat("en-IN", { timeZone: standup.timezone, timeZoneName: "short" })
        .formatToParts(new Date())
        .find((p) => p.type === "timeZoneName")?.value ?? standup.timezone)
    : "";
  const eyebrow = [
    format(parseISO(today), "EEEE, d MMM yyyy"),
    standup ? `Standup at ${standup.standupTime} ${tzShort}${countdown ? ` (${countdown})` : ""}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const todayUpdate = updates[0] ?? null;

  // Yesterday pre-fill (FR-UPD-02): the latest phase move / start / completion per item since the
  // previous working day. Moving a task back to To do is not news, so it is left out.
  const latestMove = new Map<string, (typeof moves)[number]>();
  for (const m of moves) latestMove.set(m.itemId, m);
  const yesterdayPrefill = [...latestMove.values()]
    .map((m) => {
      if (m.eventType === "closed") {
        return m.toStage >= 1 && m.toStage <= 7 ? `Completed ${m.itemKey} in ${stageName(m.toStage)}.` : `Completed ${m.itemKey}.`;
      }
      if (m.eventType === "status_changed") return m.toStatus === "in_progress" ? `Started ${m.itemKey}.` : null;
      return `Moved ${m.itemKey} to ${stageName(m.toStage)}.`;
    })
    .filter(Boolean)
    .join(" ");
  const prefillHint =
    !todayUpdate && yesterdayPrefill
      ? `Pre-filled from tasks you moved, started or completed since ${format(parseISO(previousDay), "EEEE")}`
      : null;

  // Bucket project filter (?project=<id>), limited to projects present in the bucket.
  const projects = [...new Map(items.map((i) => [i.projectId, `${i.projectKey} · ${i.projectName}`])).entries()].sort(
    (a, b) => a[1].localeCompare(b[1]),
  );
  const projectParam = first(sp.project);
  const projectFilter = projects.some(([id]) => id === projectParam) ? projectParam! : null;
  const bucketItems = projectFilter ? items.filter((i) => i.projectId === projectFilter) : items;
  const itemParam = first(sp.item);
  const itemQuery = (id: string) => `?${projectFilter ? `project=${projectFilter}&` : ""}item=${id}`;

  const projectLabels = new Map(
    [...projectInfo.entries()].map(([id, p]) => [id, `${p.key} · ${p.clientCode}`]),
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={eyebrow}
        title={`Good ${dayPart}, ${firstName}`}
        actions={
          todayUpdate ? (
            <Pill tone={STATUS_TONE[todayUpdate.status]}>Update submitted · {STATUS_LABEL[todayUpdate.status]}</Pill>
          ) : (
            <Pill tone="warning">Update not submitted yet</Pill>
          )
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="flex flex-col gap-6">
          <Panel title="Daily update">
            <UpdateForm
              items={items.filter((i) => isOpen(i.status))}
              todayUpdate={todayUpdate}
              yesterdayPrefill={yesterdayPrefill}
              prefillHint={prefillHint}
              mentionables={mentionables}
            />
          </Panel>

          {blockers.length > 0 ? (
            <Panel title="My open blockers" subtitle="Working days since each was raised">
              <OpenBlockers blockers={blockers} today={today} timeZone={COMPANY_TIME_ZONE} holidays={holidays} />
            </Panel>
          ) : null}
        </div>

        <div className="flex flex-col gap-6">
          {/* Today view (plan S1, D4): today's capacity against the tasks picked for Today, or – until
              today's update is posted – tasks due today or overdue. Phases 2–7 only. */}
          <Panel
            title="My availability · today"
            subtitle={
              mine
                ? mine.input.hasUpdateToday
                  ? "Counts the tasks you picked for Today (Requirements to UAT) and work completed today."
                  : "No update yet, so this counts tasks due today or overdue, plus work completed today. Post your update to use your Today picks."
                : undefined
            }
          >
            {mine ? (
              mine.day.capacity === 0 && mine.day.load === 0 ? (
                <EmptyState
                  title={isWorkingDay(today, new Set(mine.input.holidays)) ? "No capacity today (leave or non-project time)." : "Not a working day."}
                />
              ) : (
                <AvailabilityDetail title={format(parseISO(today), "EEEE d MMM")} availability={mine.day} />
              )
            ) : (
              <EmptyState title="No availability data yet." />
            )}
          </Panel>

          <Panel title="My availability · this week">
            {mine ? (
              <WeekAvailability
                capPct={capPct}
                availability={mine.week}
                input={mine.input}
                week={week}
                today={today}
                projectLabels={projectLabels}
                nonProject={nonProject}
                leave={myLeave}
              />
            ) : (
              <EmptyState title="No availability data yet." />
            )}
          </Panel>

          <Panel
            title="My bucket · by phase"
            actions={
              projects.length > 1 ? (
                <form method="get" action="/my-day" aria-label="Filter bucket by project" className="flex items-center gap-2">
                  {itemParam ? <input type="hidden" name="item" value={itemParam} /> : null}
                  <label htmlFor="bucket-project" className="text-xs text-ink-3">
                    Project
                  </label>
                  <AutoSubmitSelect
                    id="bucket-project"
                    name="project"
                    defaultValue={projectFilter ?? ""}
                    className="h-9 w-44 text-[13px]"
                  >
                    <option value="">All projects</option>
                    {projects.map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </AutoSubmitSelect>
                  <noscript>
                    <Button type="submit" variant="outline" size="sm">
                      Show
                    </Button>
                  </noscript>
                </form>
              ) : null
            }
          >
            <BucketList
              items={bucketItems}
              today={today}
              timeZone={COMPANY_TIME_ZONE}
              holidays={holidays}
              canEdit={(item) => canEditItem(viewer, item)}
              itemHref={(item) => itemQuery(item.id)}
              emptyText={projectFilter ? "No open tasks in this project." : "No open tasks are assigned to you."}
            />
          </Panel>
        </div>
      </div>

      <ItemPanelFromParams searchParams={searchParams} />
    </div>
  );
}
