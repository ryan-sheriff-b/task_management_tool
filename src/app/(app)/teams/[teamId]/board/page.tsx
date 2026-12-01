import type React from "react";
import Link from "next/link";
import { format, parseISO } from "date-fns";
import { forbidden, notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm } from "@/components/action-form";
import { formatDue } from "@/components/bucket/bucket-list";
import { ItemPanelFromParams } from "@/components/item-panel/item-panel";
import { STATUS_LABEL, STATUS_TONE } from "@/components/my-day/update-form";
import { formatHours } from "@/components/dash/availability-bar";
import { Avatar } from "@/components/dash/avatar";
import { DataTable, DataTableBody, DataTableCell, DataTableHead, DataTableHeader, DataTableRow } from "@/components/dash/data-table";
import { EmptyState } from "@/components/dash/empty-state";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";
import { Pill, Tag } from "@/components/dash/pill";
import { StatTile } from "@/components/dash/stat-tile";
import { Button } from "@/components/ui/button";
import { getAvailability } from "@/lib/data/availability";
import { listDailyUpdates, listOpenBlockersForItems, listOpenItemsForUsers } from "@/lib/data/items";
import { DataError } from "@/lib/data/projects";
import { listRecentStandups } from "@/lib/data/standups";
import { getTeam, listTeamLeads, listTeamMembers } from "@/lib/data/teams";
import { getViewer } from "@/lib/data/viewer";
import { BAND_LABEL, band as bandOf, roundPct } from "@/lib/domain/availability";
import { addDaysIso, isIsoDate, todayIn, type IsoDate } from "@/lib/domain/dates";
import { blockerAgeDays, daysInStage, flagsFor } from "@/lib/domain/flags";
import { stageName } from "@/lib/domain/stages";
import { workWeekOf } from "@/lib/domain/working-days";
import { NativeSelect } from "@/components/native-select";
import { AutoSubmitSelect } from "@/components/auto-submit-select";
import { BAND_TEXT, HeaderPopover, MemberBar } from "./board-parts";
import { startStandup } from "../standup/actions";
import { SubmitButton } from "@/components/submit-button";

// S2 Team Board (FR-UPD-04 submission tracker, FR-AVL-03 availability sorted by free hours,
// FR-BLK-02 blocker ageing, FR-STD-07 lead filter). Everything is read with the viewer's JWT, so
// RLS decides which items are visible; other projects appear only as masked aggregates.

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
  const leadRaw = first(sp.lead);
  const leadParsed = z.uuid().safeParse(leadRaw);
  const leadFilter = leadParsed.success ? leadParsed.data : null;
  const weekRaw = first(sp.week);
  // Any valid date snaps to the Monday of its week; anything else means "this week".
  const weekStart = weekRaw && isIsoDate(weekRaw) ? workWeekOf(weekRaw).from : null;
  const itemParsed = z.uuid().safeParse(first(sp.item));
  const openItem = itemParsed.success ? itemParsed.data : null;

  // Load inside try (DataError → friendly message); build JSX outside it.
  let board: React.ReactNode;
  let failure: string | null = null;
  try {
    board = await Board({ teamId: parsedId.data, leadFilter, weekStart, openItem });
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

/** Short stage names for the compact "Dev 2 · Review 1" summary. */
const SHORT_STAGE: Record<number, string> = { 1: "Backlog", 2: "Req", 3: "Design", 4: "Dev", 5: "Review", 6: "QA", 7: "UAT" };

async function Board({
  teamId,
  leadFilter,
  weekStart,
  openItem,
}: {
  teamId: string;
  leadFilter: string | null;
  weekStart: IsoDate | null;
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
  const memberIds = members.map((m) => m.userId);
  const today = todayIn(team.timezone);
  const currentWeek = workWeekOf(today);
  const week = weekStart ? workWeekOf(weekStart) : currentWeek;
  const isCurrentWeek = week.from === currentWeek.from;

  // Links keep the other filters: lead, week, and (for items) open the panel.
  const query = (overrides: { lead?: string | null; week?: string | null; item?: string }) => {
    const params = new URLSearchParams();
    const lead = overrides.lead === undefined ? leadFilter : overrides.lead;
    const wk = overrides.week === undefined ? (isCurrentWeek ? null : week.from) : overrides.week;
    if (lead) params.set("lead", lead);
    if (wk) params.set("week", wk);
    if (overrides.item) params.set("item", overrides.item);
    const qs = params.toString();
    return qs ? `?${qs}` : "";
  };
  const boardPath = `/teams/${teamId}/board`;
  const itemHref = (id: string) => query({ item: id });

  const [updates, availability, items] = await Promise.all([
    listDailyUpdates(memberIds, today),
    getAvailability(memberIds, today, week),
    listOpenItemsForUsers(memberIds),
  ]);
  const blockers = await listOpenBlockersForItems(items.filter((i) => i.isBlocked).map((i) => i.id));

  const updateBy = new Map(updates.map((u) => [u.userId, u]));
  const nameOf = new Map(allMembers.map((m) => [m.userId, m.name]));
  const canStart = viewer.isSysadmin || viewer.ledTeamIds.has(teamId);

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
  const flagsByItem = new Map(items.map((i) => [i.id, flagsFor(i, { staleDays: i.staleDays }, today, team.timezone)]));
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

  const leadName = leadFilter ? leads.find((l) => l.userId === leadFilter)?.name : null;

  // Team utilisation: total load over total capacity for the week (people on leave included).
  const withCapacity = members.filter((m) => availability.has(m.userId));
  const teamLoad = withCapacity.reduce((sum, m) => sum + (availability.get(m.userId)?.week.load ?? 0), 0);
  const teamCapacity = withCapacity.reduce((sum, m) => sum + (availability.get(m.userId)?.week.capacity ?? 0), 0);
  const teamPct = teamCapacity > 0 ? (teamLoad / teamCapacity) * 100 : null;
  const teamBand = teamPct === null ? null : bandOf(teamPct);
  const blockersOverDay = blockers.filter((b) => blockerAgeDays(b.raisedAt, today, team.timezone) >= 1).length;

  // Header filters: one GET form, applied on change (AutoSubmitSelect) or with Apply without JS.
  const memberCount = (leadId: string | null) =>
    leadId ? allMembers.filter((m) => m.leadId === leadId).length : allMembers.length;
  const weekOptions = Array.from({ length: 7 }, (_, k) => addDaysIso(currentWeek.from, (k - 4) * 7));
  if (!weekOptions.includes(week.from)) weekOptions.push(week.from);
  weekOptions.sort();
  const weekText = (monday: IsoDate) => {
    const friday = workWeekOf(monday).to;
    return `${format(parseISO(monday), "d MMM")} – ${format(parseISO(friday), "d MMM")}`;
  };
  const tzShort =
    new Intl.DateTimeFormat("en-IN", { timeZone: team.timezone, timeZoneName: "short" })
      .formatToParts(new Date())
      .find((p) => p.type === "timeZoneName")?.value ?? team.timezone;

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
      <PageHeader
        eyebrow={`${format(parseISO(today), "EEEE, d MMM yyyy")} · Standup ${team.standupTime} ${tzShort} · ${team.timeboxMin} min`}
        title={team.name}
        actions={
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
                  {weekOptions.map((monday) => (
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
        }
      />

      <section aria-label="Key metrics" className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-5">
        <StatTile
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
        <StatTile label="Stale items" value={staleItems.length} meta={`Same stage > ${staleLimit} working days`} />
        <StatTile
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
            actions={<span className="text-xs text-ink-3">Bar = load vs capacity · line = 100%</span>}
            padded={false}
          >
            {sorted.length === 0 ? (
              <div className="px-6 pb-6">
                <EmptyState title={`No members${leadName ? ` for ${leadName}` : ""}.`} />
              </div>
            ) : (
              <DataTable label="Team members">
                <DataTableHeader>
                  <DataTableRow>
                    <DataTableHead className="pl-6">Member</DataTableHead>
                    <DataTableHead>Update</DataTableHead>
                    <DataTableHead>Availability (h)</DataTableHead>
                    <DataTableHead>Items by stage</DataTableHead>
                    <DataTableHead className="pr-6">Flags</DataTableHead>
                  </DataTableRow>
                </DataTableHeader>
                <DataTableBody>
                  {sorted.map((m) => {
                    const a = availability.get(m.userId);
                    const update = updateBy.get(m.userId);
                    const leave = onLeave.has(m.userId);
                    const mine = itemsByUser.get(m.userId) ?? [];
                    const allocation = (a?.input.allocations ?? [])
                      .filter((al) => al.fromDate <= week.to && (al.toDate === null || al.toDate >= week.from))
                      .map((al) => `${al.label} ${roundPct(al.percent)}%`)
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
                    const projectOver = (a?.week.byProject ?? []).filter((p) => p.band === "over");
                    const flags: Array<{ text: string; tone: "critical" | "warning" }> = [
                      ...projectOver.map((p) => ({
                        text: `${p.label} share ${Number.isFinite(p.utilisationPct) ? `${roundPct(p.utilisationPct)}%` : "over"}`,
                        tone: "warning" as const,
                      })),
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
                              <span className="text-xs text-ink-3">{allocation || "No allocation this week"}</span>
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
                          ) : a ? (
                            <MemberBar loadH={a.week.load} capacityH={a.week.capacity} />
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
                    <Link
                      href={`/teams/${teamId}/standup/${s.id}`}
                      className="num text-[13px] font-medium text-ink underline-offset-4 hover:underline"
                    >
                      {format(parseISO(s.date), "EEE d MMM")}
                      <span className="font-normal text-ink-2">
                        {" "}
                        · {s.leadId ? `Lead: ${leads.find((l) => l.userId === s.leadId)?.name ?? "Unknown"}` : "All leads"}
                      </span>
                    </Link>
                    <Tag tone={s.endedAt ? "muted" : "info"}>{s.endedAt ? "Ended · summary" : "In progress"}</Tag>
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
                  <form method="get" action={boardPath} aria-label="Raise a blocker on an item" className="flex flex-col gap-2">
                    {leadFilter ? <input type="hidden" name="lead" value={leadFilter} /> : null}
                    {!isCurrentWeek ? <input type="hidden" name="week" value={week.from} /> : null}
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
                  const age = blockerAgeDays(b.raisedAt, today, team.timezone);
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
                  const days = daysInStage(item.stageSince, today, team.timezone);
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
                        <span className="shrink-0 text-xs font-medium text-warning">{days} d in stage</span>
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
