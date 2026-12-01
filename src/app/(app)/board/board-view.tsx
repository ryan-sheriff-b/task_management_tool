import type { ReactNode } from "react";
import Link from "next/link";
import { format, parseISO } from "date-fns";
import { formatDue } from "@/components/bucket/bucket-list";
import { STATUS_LABEL, STATUS_TONE } from "@/components/my-day/update-form";
import { formatHours } from "@/components/dash/availability-bar";
import { Avatar } from "@/components/dash/avatar";
import { DataTable, DataTableBody, DataTableCell, DataTableHead, DataTableHeader, DataTableRow } from "@/components/dash/data-table";
import { EmptyState } from "@/components/dash/empty-state";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";
import { Pill, Tag } from "@/components/dash/pill";
import { StatTile } from "@/components/dash/stat-tile";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { getAvailability, getPlannedCap } from "@/lib/data/availability";
import { listDailyUpdates, listOpenBlockersForItems, listOpenItemsForUsers } from "@/lib/data/items";
import { BAND_LABEL, band as bandOf, roundPct } from "@/lib/domain/availability";
import { addDaysIso, isIsoDate, type IsoDate } from "@/lib/domain/dates";
import { blockerAgeDays, daysInStage, flagsFor } from "@/lib/domain/flags";
import { stageName } from "@/lib/domain/stages";
import { workWeekOf } from "@/lib/domain/working-days";
import { BAND_TEXT, HeaderPopover, MemberBar } from "./board-parts";
import { DeleteStandupButton } from "@/components/standup/delete-standup-button";
import { getViewer } from "@/lib/data/viewer";

// Team Board body (S2, /board): FR-UPD-04 submission tracker, FR-AVL-03 availability sorted by
// free hours, FR-BLK-02 blocker ageing. People are organised by project (no teams). Everything is
// read with the viewer's JWT, so RLS decides which items are visible; other projects appear only
// as masked aggregates.

export type BoardMember = {
  userId: string;
  name: string;
  /** Projects the person is a member of (visible to the viewer); empty = not on a project. */
  projects: { id: string; key: string }[];
};

export type BoardSession = {
  id: string;
  href: string;
  date: string;
  /** e.g. "PAY Payments revamp" or "Everyone". */
  label: string;
  ended: boolean;
};

/** Short phase names for the compact "Dev 2 · Review 1" summary (open tasks only). */
const SHORT_STAGE: Record<number, string> = { 1: "Backlog", 2: "Req", 3: "Design", 4: "Dev", 5: "Review", 6: "QA", 7: "UAT" };

// ---------------------------------------------------------------------------
// Header helpers shared by both boards
// ---------------------------------------------------------------------------

/** The selected week (any valid date snaps to its Monday) and whether it is the current week. */
export function resolveWeek(weekRaw: string | undefined, today: IsoDate) {
  const weekStart = weekRaw && isIsoDate(weekRaw) ? workWeekOf(weekRaw).from : null;
  const currentWeek = workWeekOf(today);
  const week = weekStart ? workWeekOf(weekStart) : currentWeek;
  return { week, currentWeek, isCurrentWeek: week.from === currentWeek.from };
}

/** Four past weeks, this week and two next weeks (plus the selected one if outside). */
export function weekOptionsFor(currentMonday: IsoDate, selectedMonday: IsoDate): IsoDate[] {
  const options = Array.from({ length: 7 }, (_, k) => addDaysIso(currentMonday, (k - 4) * 7));
  if (!options.includes(selectedMonday)) options.push(selectedMonday);
  return options.sort();
}

export function weekText(monday: IsoDate): string {
  const friday = workWeekOf(monday).to;
  return `${format(parseISO(monday), "d MMM")} – ${format(parseISO(friday), "d MMM")}`;
}

/** "IST" for Asia/Kolkata, etc. */
export function tzShortName(timeZone: string): string {
  return (
    new Intl.DateTimeFormat("en-IN", { timeZone, timeZoneName: "short" })
      .formatToParts(new Date())
      .find((p) => p.type === "timeZoneName")?.value ?? timeZone
  );
}

// ---------------------------------------------------------------------------
// Board body
// ---------------------------------------------------------------------------

type BoardViewProps = {
  eyebrow: string;
  title: ReactNode;
  /** Filters form and Start standup control, rendered at the right of the header. */
  headerActions: ReactNode;
  timezone: string;
  today: IsoDate;
  week: { from: IsoDate; to: IsoDate };
  /** People after the page's project filter. */
  members: BoardMember[];
  /** Path of this board, for the "+ Add" item picker form. */
  basePath: string;
  /** Current filters (project, week), kept on item links and the picker form. */
  linkParams: Record<string, string>;
  sessions: BoardSession[];
  /** Show each person's project keys under the name (when not filtered to one project). */
  showProjects: boolean;
  emptyLabel: string;
};

export async function BoardView({
  eyebrow,
  title,
  headerActions,
  timezone,
  today,
  week,
  members,
  basePath,
  linkParams,
  sessions,
  showProjects,
  emptyLabel,
}: BoardViewProps) {
  const memberIds = members.map((m) => m.userId);
  const [updates, availability, items, capPct, viewer] = await Promise.all([
    listDailyUpdates(memberIds, today),
    getAvailability(memberIds, today, week),
    listOpenItemsForUsers(memberIds),
    getPlannedCap(),
    getViewer(),
  ]);
  const isSysadmin = viewer.isSysadmin;
  const blockers = await listOpenBlockersForItems(items.filter((i) => i.isBlocked).map((i) => i.id));

  const itemHref = (id: string) => {
    const params = new URLSearchParams(linkParams);
    params.set("item", id);
    return `?${params.toString()}`;
  };

  const updateBy = new Map(updates.map((u) => [u.userId, u]));
  const nameOf = new Map(members.map((m) => [m.userId, m.name]));

  // On leave today = a full day of leave today (only known when this week is shown) or an
  // "On leave" status in today's update. They are skipped in the standup.
  const onLeave = new Set(
    members
      .filter((m) => {
        const leaveToday = availability.get(m.userId)?.input.leave.find((l) => l.date === today);
        return (leaveToday && leaveToday.portion >= 1) || updateBy.get(m.userId)?.status === "on_leave";
      })
      .map((m) => m.userId),
  );
  const expected = members.filter((m) => !onLeave.has(m.userId));
  const posted = expected.filter((m) => updateBy.has(m.userId));
  const pending = expected.filter((m) => !updateBy.has(m.userId));

  const itemsByUser = new Map<string, typeof items>();
  for (const item of items) {
    if (!item.assigneeId) continue;
    itemsByUser.set(item.assigneeId, [...(itemsByUser.get(item.assigneeId) ?? []), item]);
  }
  const flagsByItem = new Map(items.map((i) => [i.id, flagsFor(i, { staleDays: i.staleDays }, today, timezone)]));
  const blockersByUser = new Map<string, number>();
  for (const b of blockers) {
    if (b.assigneeId) blockersByUser.set(b.assigneeId, (blockersByUser.get(b.assigneeId) ?? 0) + 1);
  }

  const staleItems = items.filter((i) => flagsByItem.get(i.id)?.includes("stale"));
  const overdueItems = items.filter((i) => flagsByItem.get(i.id)?.includes("overdue"));
  const attention = items
    .filter((i) => flagsByItem.get(i.id)?.some((f) => f === "stale" || f === "overdue"))
    .sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));

  // Members sorted by free hours this week (most room first); on-leave members last.
  const sorted = [...members].sort((a, b) => {
    const la = onLeave.has(a.userId) ? 1 : 0;
    const lb = onLeave.has(b.userId) ? 1 : 0;
    if (la !== lb) return la - lb;
    const fa = availability.get(a.userId)?.week.free ?? -Infinity;
    const fb = availability.get(b.userId)?.week.free ?? -Infinity;
    return fb - fa || a.name.localeCompare(b.name);
  });

  // Team utilisation: total load over total capacity for the week (people on leave included).
  const withCapacity = members.filter((m) => availability.has(m.userId));
  const teamLoad = withCapacity.reduce((sum, m) => sum + (availability.get(m.userId)?.week.load ?? 0), 0);
  const teamCapacity = withCapacity.reduce((sum, m) => sum + (availability.get(m.userId)?.week.capacity ?? 0), 0);
  const teamPct = teamCapacity > 0 ? (teamLoad / teamCapacity) * 100 : null;
  const teamBand = teamPct === null ? null : bandOf(teamPct);
  const blockersOverDay = blockers.filter((b) => blockerAgeDays(b.raisedAt, today, timezone) >= 1).length;

  // Stale threshold for the tile text (projects can differ; show the smallest).
  const staleLimit = items.length > 0 ? Math.min(...items.map((i) => i.staleDays)) : 3;
  const firstName = (name: string | null | undefined) => (name ?? "").split(" ")[0] || "Unassigned";

  // "On leave until 2 Dec": last day of the full-day leave run that includes today.
  const leaveUntil = (userId: string): IsoDate | null => {
    const days = new Set(
      (availability.get(userId)?.input.leave ?? []).filter((l) => l.portion >= 1).map((l) => l.date),
    );
    if (!days.has(today)) return null;
    let last = today;
    for (let d = addDaysIso(today, 1); d <= addDaysIso(today, 21); d = addDaysIso(d, 1)) {
      const weekend = [0, 6].includes(parseISO(d).getDay());
      if (days.has(d)) last = d;
      else if (!weekend) break;
    }
    return last;
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow={eyebrow} title={title} actions={headerActions} />

      <section aria-label="Key metrics" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatTile
          compact
          label="Updates submitted"
          value={posted.length}
          unit={`of ${expected.length}`}
          meta={
            [
              pending.length === 0 ? "Everyone has posted" : `${pending.map((m) => firstName(m.name)).join(", ")} pending`,
              onLeave.size > 0 ? `${[...onLeave].map((id) => firstName(nameOf.get(id))).join(", ")} on leave` : "",
            ]
              .filter(Boolean)
              .join(" · ")
          }
        />
        <StatTile
          compact
          label="Team utilisation"
          value={teamPct === null ? "–" : `${roundPct(teamPct)}%`}
          meta={
            teamBand ? (
              <span className={`font-medium ${BAND_TEXT[teamBand]}`}>
                {BAND_LABEL[teamBand]} · {formatHours(teamLoad)} of {formatHours(teamCapacity)} h
              </span>
            ) : (
              "No capacity this week"
            )
          }
        />
        <StatTile
          compact
          label="Open blockers"
          value={blockers.length}
          meta={
            blockersOverDay > 0 ? (
              <span className="font-medium text-critical">{blockersOverDay} older than 1 day</span>
            ) : (
              "None older than 1 day"
            )
          }
        />
        <StatTile compact label="Stale items" value={staleItems.length} meta={`Same phase > ${staleLimit} working days`} />
        <StatTile
          compact
          label="Overdue items"
          value={overdueItems.length}
          meta={
            overdueItems.length > 0
              ? overdueItems
                  .slice(0, 2)
                  .map((i) => `${i.key} · due ${formatDue(i.dueDate)}`)
                  .join(" · ")
              : "Nothing past its due date"
          }
        />
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Panel
            title="Members · sorted by free hours this week"
            actions={<span className="text-xs text-ink-3">{`Full bar = capacity · line = ${roundPct(capPct)}% planned limit`}</span>}
            padded={false}
          >
            {sorted.length === 0 ? (
              <div className="px-6 pb-6">
                <EmptyState title={emptyLabel} />
              </div>
            ) : (
              <DataTable label="People">
                <DataTableHeader>
                  <DataTableRow>
                    <DataTableHead className="pl-6">Member</DataTableHead>
                    <DataTableHead>Update</DataTableHead>
                    <DataTableHead>Availability (h)</DataTableHead>
                    <DataTableHead>Open tasks by phase</DataTableHead>
                    <DataTableHead className="pr-6">Flags</DataTableHead>
                  </DataTableRow>
                </DataTableHeader>
                <DataTableBody>
                  {sorted.map((m) => {
                    const a = availability.get(m.userId);
                    const update = updateBy.get(m.userId);
                    const leave = onLeave.has(m.userId);
                    const mine = itemsByUser.get(m.userId) ?? [];
                    // Planned task hours per project this week (allocation % was removed).
                    const allocation = (a?.week.byProject ?? [])
                      .map((p) => `${p.label} ${formatHours(p.load)} h`)
                      .join(" · ");
                    const stageCounts = new Map<number, number>();
                    for (const i of mine) stageCounts.set(i.stage, (stageCounts.get(i.stage) ?? 0) + 1);
                    const byStage = [...stageCounts.entries()]
                      .sort(([x], [y]) => x - y)
                      .map(([stage, n]) => `${SHORT_STAGE[stage] ?? stageName(stage)} ${n}`)
                      .join(" · ");
                    const stale = mine.filter((i) => flagsByItem.get(i.id)?.includes("stale")).length;
                    const overdue = mine.filter((i) => flagsByItem.get(i.id)?.includes("overdue")).length;
                    const blocked = blockersByUser.get(m.userId) ?? 0;
                    const abovePlanned = a ? a.week.utilisationPct > capPct : false;
                    const flags: Array<{ text: string; tone: "critical" | "warning" }> = [
                      ...(abovePlanned
                        ? [
                            {
                              text: `Above ${roundPct(capPct)}% planned${Number.isFinite(a!.week.utilisationPct) ? ` (${roundPct(a!.week.utilisationPct)}%)` : ""}`,
                              tone: "critical" as const,
                            },
                          ]
                        : []),
                      ...(overdue > 0 ? [{ text: `${overdue} overdue`, tone: "critical" as const }] : []),
                      ...(stale > 0 ? [{ text: `${stale} stale`, tone: "warning" as const }] : []),
                      ...(blocked > 0 ? [{ text: `${blocked} blocker${blocked === 1 ? "" : "s"}`, tone: "warning" as const }] : []),
                    ];
                    const until = leave ? leaveUntil(m.userId) : null;
                    return (
                      <DataTableRow key={m.userId}>
                        <DataTableCell className="pl-6 whitespace-normal">
                          <span className="flex min-w-0 items-center gap-2.5">
                            <Avatar name={m.name} size="sm" />
                            <span className="flex min-w-0 flex-col">
                              <Link
                                href={`/people/${m.userId}`}
                                className={`truncate text-[13px] font-medium underline-offset-4 hover:underline ${leave ? "text-ink-3" : "text-focus"}`}
                              >
                                {m.name}
                              </Link>
                              {showProjects && m.projects.length > 0 ? (
                                <span className="text-xs text-ink-2">{m.projects.map((pr) => pr.key).join(" · ")}</span>
                              ) : null}
                              <span className="text-xs text-ink-3">
                                {m.projects.length === 0 ? "Not on a project" : allocation || "Nothing planned this week"}
                              </span>
                            </span>
                          </span>
                        </DataTableCell>
                        <DataTableCell>
                          {leave ? (
                            <Pill tone="muted">On leave</Pill>
                          ) : update ? (
                            <Pill tone={STATUS_TONE[update.status]}>{STATUS_LABEL[update.status]}</Pill>
                          ) : (
                            <Pill tone="warning">Not submitted</Pill>
                          )}
                        </DataTableCell>
                        <DataTableCell className="whitespace-normal">
                          {leave ? (
                            <span className="num text-xs text-ink-3">
                              {until ? `On leave until ${format(parseISO(until), "d MMM")}` : "On leave today"}
                              {a ? ` · ${formatHours(a.week.load)} / ${formatHours(a.week.capacity)} h` : ""}
                            </span>
                          ) : m.projects.length === 0 ? (
                            <span className="text-xs text-ink-3">—</span>
                          ) : a ? (
                            <MemberBar loadH={a.week.load} capacityH={a.week.capacity} limitPct={capPct} />
                          ) : (
                            <span className="text-xs text-ink-3">Not available</span>
                          )}
                        </DataTableCell>
                        <DataTableCell className="whitespace-normal text-ink-2">{byStage || "—"}</DataTableCell>
                        <DataTableCell className="pr-6 whitespace-normal text-xs">
                          {leave ? (
                            <span className="text-ink-3">Skipped in standup</span>
                          ) : flags.length === 0 ? (
                            <span className="text-ink-3">—</span>
                          ) : (
                            <span>
                              {flags.map((f, k) => (
                                <span key={f.text}>
                                  {k > 0 ? <span className="text-ink-3"> · </span> : null}
                                  <span className={`font-medium ${f.tone === "critical" ? "text-critical" : "text-warning"}`}>
                                    {f.text}
                                  </span>
                                </span>
                              ))}
                            </span>
                          )}
                        </DataTableCell>
                      </DataTableRow>
                    );
                  })}
                </DataTableBody>
              </DataTable>
            )}
          </Panel>

          <Panel title="Recent standups">
            {sessions.length === 0 ? (
              <EmptyState title="No standups yet." />
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {sessions.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <Link href={s.href} className="num text-[13px] font-medium text-ink underline-offset-4 hover:underline">
                      {format(parseISO(s.date), "EEE d MMM")}
                      <span className="font-normal text-ink-2"> · {s.label}</span>
                    </Link>
                    <span className="flex items-center gap-1.5">
                      <Tag tone={s.ended ? "muted" : "info"}>{s.ended ? "Ended · summary" : "In progress"}</Tag>
                      {isSysadmin ? (
                        <DeleteStandupButton sessionId={s.id} label={`${format(parseISO(s.date), "EEE d MMM")} · ${s.label}`} />
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          <Panel
            title="Open blockers"
            actions={
              items.length > 0 ? (
                <HeaderPopover label="+ Add">
                  <form method="get" action={basePath} aria-label="Raise a blocker on an item" className="flex flex-col gap-2">
                    {Object.entries(linkParams).map(([name, value]) => (
                      <input key={name} type="hidden" name={name} value={value} />
                    ))}
                    <span className="text-xs text-ink-3">Pick the blocked item; its panel has the blocker form.</span>
                    <NativeSelect name="item" required defaultValue="" aria-label="Item to raise a blocker on">
                      <option value="" disabled>
                        Choose an item
                      </option>
                      {items.map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.key} {i.title}
                        </option>
                      ))}
                    </NativeSelect>
                    <Button type="submit" size="sm" className="self-end">
                      Open item
                    </Button>
                  </form>
                </HeaderPopover>
              ) : null
            }
          >
            {blockers.length === 0 ? (
              <EmptyState title="No open blockers on items you can see." />
            ) : (
              <ul className="flex flex-col gap-2.5">
                {blockers.map((b) => {
                  const age = blockerAgeDays(b.raisedAt, today, timezone);
                  const old = age >= 1;
                  return (
                    <li
                      key={b.id}
                      className={`flex flex-col gap-1.5 rounded-[10px] border p-3.5 ${old ? "border-critical/40 bg-critical/5" : "border-border bg-card"}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <Link
                          href={itemHref(b.workItemId)}
                          scroll={false}
                          className="min-w-0 text-[13px] font-semibold text-ink underline-offset-4 hover:underline"
                        >
                          {b.itemKey} · {b.description}
                        </Link>
                        <span className={`shrink-0 text-xs font-medium ${old ? "text-critical" : "text-ink-3"}`}>
                          {old ? `${age} day${age === 1 ? "" : "s"}` : "Today"}
                        </span>
                      </div>
                      <p className="text-xs text-ink-3">
                        <span className="capitalize">{b.category}</span>
                        {b.ownerName ? ` · Owner: ${b.ownerName}` : ""} · Raised by {b.raisedByName ?? "unknown"}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel title="Needs attention">
            {attention.length === 0 ? (
              <EmptyState title="Nothing stale or overdue." />
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {attention.map((item) => {
                  const flags = flagsByItem.get(item.id) ?? [];
                  const isOverdue = flags.includes("overdue");
                  const days = daysInStage(item.stageSince, today, timezone);
                  return (
                    <li key={item.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                      <Link
                        href={itemHref(item.id)}
                        scroll={false}
                        className="min-w-0 text-[13px] text-focus underline-offset-4 hover:underline"
                      >
                        <span className="font-semibold">{item.key}</span>{" "}
                        {isOverdue ? "Overdue" : stageName(item.stage)} · {firstName(item.assigneeName)}
                      </Link>
                      {isOverdue ? (
                        <span className="shrink-0 text-xs font-medium text-critical">due {formatDue(item.dueDate)}</span>
                      ) : (
                        <span className="shrink-0 text-xs font-medium text-warning">{days} d in phase</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
