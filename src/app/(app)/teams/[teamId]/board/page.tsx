import type React from "react";
import Link from "next/link";
import { format, parseISO } from "date-fns";
import { forbidden, notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm } from "@/components/action-form";
import { FlagBadges, formatDue } from "@/components/bucket/bucket-list";
import { ItemPanelFromParams } from "@/components/item-panel/item-panel";
import { STATUS_LABEL, STATUS_TONE } from "@/components/my-day/update-form";
import { AvailabilityBar, formatHours, toneForBand } from "@/components/dash/availability-bar";
import { Avatar } from "@/components/dash/avatar";
import { DataTable, DataTableBody, DataTableCell, DataTableHead, DataTableHeader, DataTableRow } from "@/components/dash/data-table";
import { EmptyState } from "@/components/dash/empty-state";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";
import { Chip, Pill, Tag } from "@/components/dash/pill";
import { Segmented, type SegmentedItem } from "@/components/dash/segmented";
import { StatTile } from "@/components/dash/stat-tile";
import { Button, buttonVariants } from "@/components/ui/button";
import { getAvailability } from "@/lib/data/availability";
import { listDailyUpdates, listOpenBlockersForItems, listOpenItemsForUsers } from "@/lib/data/items";
import { DataError } from "@/lib/data/projects";
import { listRecentStandups } from "@/lib/data/standups";
import { getTeam, listTeamLeads, listTeamMembers } from "@/lib/data/teams";
import { getViewer } from "@/lib/data/viewer";
import { BAND_LABEL, roundPct } from "@/lib/domain/availability";
import { todayIn } from "@/lib/domain/dates";
import { blockerAgeDays, flagsFor } from "@/lib/domain/flags";
import { stageName } from "@/lib/domain/stages";
import { startStandup } from "../standup/actions";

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

  // Load inside try (DataError → friendly message); build JSX outside it.
  let board: React.ReactNode;
  let failure: string | null = null;
  try {
    board = await Board({ teamId: parsedId.data, leadFilter });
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

async function Board({ teamId, leadFilter }: { teamId: string; leadFilter: string | null }) {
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
  const leadQuery = leadFilter ? `lead=${leadFilter}&` : "";
  const itemHref = (id: string) => `?${leadQuery}item=${id}`;

  const [updates, availability, items] = await Promise.all([
    listDailyUpdates(memberIds, today),
    getAvailability(memberIds, today),
    listOpenItemsForUsers(memberIds),
  ]);
  const blockers = await listOpenBlockersForItems(items.filter((i) => i.isBlocked).map((i) => i.id));

  const updateBy = new Map(updates.map((u) => [u.userId, u]));
  const nameOf = new Map(allMembers.map((m) => [m.userId, m.name]));
  const canStart = viewer.isSysadmin || viewer.ledTeamIds.has(teamId);
  const posted = members.filter((m) => updateBy.has(m.userId));
  const missing = members.filter((m) => !updateBy.has(m.userId));

  const sorted = [...members].sort((a, b) => {
    const fa = availability.get(a.userId)?.week.free ?? -Infinity;
    const fb = availability.get(b.userId)?.week.free ?? -Infinity;
    return fb - fa || a.name.localeCompare(b.name);
  });

  const flagged = items
    .map((item) => ({ item, flags: flagsFor(item, { staleDays: item.staleDays }, today, team.timezone) }))
    .filter(({ flags }) => flags.includes("stale") || flags.includes("overdue"));

  const leadName = leadFilter ? leads.find((l) => l.userId === leadFilter)?.name : null;

  // Team totals: sums of the per-person week figures already computed above (display only).
  const withCapacity = members.filter((m) => availability.has(m.userId));
  const teamFree = withCapacity.reduce((sum, m) => sum + (availability.get(m.userId)?.week.free ?? 0), 0);
  const blockersOverDay = blockers.filter((b) => blockerAgeDays(b.raisedAt, today, team.timezone) >= 1).length;

  const leadItems: SegmentedItem[] = [
    { key: "all", label: "All leads", href: `/teams/${teamId}/board`, active: !leadFilter },
    ...leads.map((l) => ({
      key: l.userId,
      label: l.name,
      href: `/teams/${teamId}/board?lead=${l.userId}`,
      active: leadFilter === l.userId,
    })),
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={format(parseISO(today), "EEEE d MMMM yyyy")}
        title={`${team.name} – Team Board`}
        subtitle={`Standup at ${team.standupTime} (${team.timezone}, ${team.timeboxMin} minutes)`}
        actions={
          <>
            <Segmented label="Lead filter" items={leadItems} />
            <Link href={`/teams/${teamId}`} className={buttonVariants({ variant: "ghost" })}>
              Team settings
            </Link>
            {canStart ? (
              <ActionForm action={startStandup} label="Start standup" className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="teamId" value={teamId} />
                <input type="hidden" name="leadId" value={leadFilter ?? ""} />
                <Button type="submit" size="lg">
                  Start standup{leadName ? ` (${leadName}'s members)` : ""}
                </Button>
              </ActionForm>
            ) : null}
          </>
        }
      />

      <section aria-label="Key metrics" className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Updates posted"
          value={posted.length}
          unit={`of ${members.length}`}
          meter={{ value: members.length > 0 ? (posted.length / members.length) * 100 : 0, tone: missing.length === 0 ? "good" : undefined }}
          meta={missing.length === 0 ? "Everyone has posted today" : `${missing.length} not posted yet`}
        />
        <StatTile
          label="Free hours this week"
          value={formatHours(teamFree)}
          unit="h"
          meta={`Team total across ${withCapacity.length} ${withCapacity.length === 1 ? "person" : "people"} with capacity`}
        />
        <StatTile
          label="Open blockers"
          value={blockers.length}
          meta="On items you can see"
          note={
            blockersOverDay > 0
              ? { tone: "critical", text: `${blockersOverDay} older than 1 working day` }
              : undefined
          }
        />
        <StatTile
          label="Stale and overdue"
          value={flagged.length}
          meta="Items past their stage limit or due date"
          note={flagged.length > 0 ? { tone: "warning", text: `${flagged.length} need a look` } : undefined}
        />
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <div className="flex flex-col gap-6">
          <Panel
            title="Submission tracker"
            subtitle={`Updates today: ${posted.length} of ${members.length} posted`}
          >
            {members.length === 0 ? (
              <EmptyState title={`No members${leadName ? ` for ${leadName}` : ""}.`} />
            ) : (
              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {posted.map((m) => {
                  const update = updateBy.get(m.userId)!;
                  return (
                    <li key={m.userId} className="flex min-w-0 items-center justify-between gap-3 rounded-[10px] border border-border bg-control px-3 py-2.5">
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Avatar name={m.name} size="sm" />
                        <span className="truncate text-[13px] font-medium text-ink">{m.name}</span>
                      </span>
                      <Pill tone={STATUS_TONE[update.status]}>Posted · {STATUS_LABEL[update.status]}</Pill>
                    </li>
                  );
                })}
                {missing.map((m) => (
                  <li key={m.userId} className="flex min-w-0 items-center justify-between gap-3 rounded-[10px] border border-border bg-control px-3 py-2.5">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Avatar name={m.name} size="sm" />
                      <span className="truncate text-[13px] font-medium text-ink">{m.name}</span>
                    </span>
                    <Pill tone="muted">Not posted</Pill>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            title="Availability this week"
            subtitle="Sorted by free hours, so new work can go to whoever has room."
          >
            {sorted.length === 0 ? (
              <EmptyState title="No members to show." />
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {sorted.map((m) => {
                  const a = availability.get(m.userId);
                  return (
                    <li key={m.userId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 py-4 first:pt-0 last:pb-0">
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Avatar name={m.name} size="sm" />
                        <Link
                          href={`/people/${m.userId}`}
                          className="truncate text-[13px] font-medium text-ink underline-offset-4 hover:underline"
                        >
                          {m.name}
                        </Link>
                      </span>
                      {a ? (
                        <Tag tone={toneForBand(a.day.band)}>
                          Today · {BAND_LABEL[a.day.band]} · {Number.isFinite(a.day.utilisationPct) ? `${roundPct(a.day.utilisationPct)}%` : "No capacity"}
                        </Tag>
                      ) : null}
                      <div className="col-span-2">
                        {a ? (
                          <AvailabilityBar capacityH={a.week.capacity} loadH={a.week.load} size="sm" />
                        ) : (
                          <p className="text-xs text-ink-3">Availability not available.</p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          <Panel title={`Open blockers (${blockers.length})`} subtitle="Working days are counted from the day each blocker was raised." padded={false}>
            {blockers.length === 0 ? (
              <div className="px-6 pb-6">
                <EmptyState title="No open blockers on items you can see." />
              </div>
            ) : (
              <DataTable label="Open blockers">
                <DataTableHeader>
                  <DataTableRow>
                    <DataTableHead className="pl-6">Item</DataTableHead>
                    <DataTableHead>Assignee</DataTableHead>
                    <DataTableHead>Blocker</DataTableHead>
                    <DataTableHead className="pr-6">Age</DataTableHead>
                  </DataTableRow>
                </DataTableHeader>
                <DataTableBody>
                  {blockers.map((b) => {
                    const age = blockerAgeDays(b.raisedAt, today, team.timezone);
                    return (
                      <DataTableRow key={b.id}>
                        <DataTableCell className="pl-6 whitespace-normal">
                          <Link href={itemHref(b.workItemId)} scroll={false} className="flex items-start gap-2 font-medium text-ink underline-offset-4 hover:underline">
                            <Chip className="shrink-0 font-mono text-[11px]">{b.itemKey}</Chip>
                            <span className="min-w-0">{b.itemTitle}</span>
                          </Link>
                        </DataTableCell>
                        <DataTableCell>{b.assigneeId ? (nameOf.get(b.assigneeId) ?? "Unknown") : "Unassigned"}</DataTableCell>
                        <DataTableCell className="whitespace-normal text-ink-2">{b.description}</DataTableCell>
                        <DataTableCell className="pr-6">
                          {age >= 1 ? (
                            <Tag tone="critical">
                              Overdue blocker · {age} working day{age === 1 ? "" : "s"}
                            </Tag>
                          ) : (
                            <Tag tone="muted">Raised today</Tag>
                          )}
                        </DataTableCell>
                      </DataTableRow>
                    );
                  })}
                </DataTableBody>
              </DataTable>
            )}
          </Panel>

          <Panel title={`Stale and overdue items (${flagged.length})`} subtitle="Past the stage limit for their project, or past the due date.">
            {flagged.length === 0 ? (
              <EmptyState title="Nothing stale or overdue." />
            ) : (
              <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-[10px] border border-border">
                {flagged.map(({ item, flags }) => (
                  <li key={item.id} className="flex flex-col gap-2 bg-card p-3.5">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <Chip className="font-mono text-[11px]">{item.key}</Chip>
                      <Link
                        href={itemHref(item.id)}
                        scroll={false}
                        className="min-w-0 text-sm font-medium text-ink underline-offset-4 hover:underline"
                      >
                        {item.title}
                      </Link>
                    </div>
                    <p className="text-xs text-ink-3">
                      {item.assigneeName ?? "Unassigned"} · {stageName(item.stage)} · Due {formatDue(item.dueDate)}
                    </p>
                    <FlagBadges flags={flags} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Recent standups" subtitle="Open one to see its summary, or continue a session in progress.">
            {sessions.length === 0 ? (
              <EmptyState title="No standups yet." />
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {sessions.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <Link
                      href={`/teams/${teamId}/standup/${s.id}`}
                      className="num text-[13px] font-medium text-ink underline-offset-4 hover:underline"
                    >
                      {s.date}
                      <span className="font-normal text-ink-2">
                        {" "}
                        · {s.leadId ? `Lead: ${leads.find((l) => l.userId === s.leadId)?.name ?? "Unknown"}` : "All leads"}
                      </span>
                    </Link>
                    <Tag tone={s.endedAt ? "muted" : "info"}>{s.endedAt ? "Ended" : "In progress"}</Tag>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
