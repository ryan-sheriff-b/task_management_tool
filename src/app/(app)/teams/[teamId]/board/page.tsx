import type React from "react";
import Link from "next/link";
import { format, parseISO } from "date-fns";
import { forbidden, notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm } from "@/components/action-form";
import { AvailabilityBar, BandLabel, pctLabel } from "@/components/availability-bar";
import { FlagBadges, formatDue } from "@/components/bucket/bucket-list";
import { ItemPanelFromParams } from "@/components/item-panel/item-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getAvailability } from "@/lib/data/availability";
import { listDailyUpdates, listOpenBlockersForItems, listOpenItemsForUsers } from "@/lib/data/items";
import { DataError } from "@/lib/data/projects";
import { listRecentStandups } from "@/lib/data/standups";
import { getTeam, listTeamLeads, listTeamMembers } from "@/lib/data/teams";
import { getViewer } from "@/lib/data/viewer";
import { roundHours } from "@/lib/domain/availability";
import { todayIn } from "@/lib/domain/dates";
import { blockerAgeDays, flagsFor } from "@/lib/domain/flags";
import { stageName } from "@/lib/domain/stages";
import { startStandup } from "../standup/actions";

// S2 Team Board (FR-UPD-04 submission tracker, FR-AVL-03 availability sorted by free hours,
// FR-BLK-02 blocker ageing, FR-STD-07 lead filter). Everything is read with the viewer's JWT, so
// RLS decides which items are visible; other projects appear only as masked aggregates.

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const STATUS_LABEL: Record<string, string> = {
  on_track: "On track",
  at_risk: "At risk",
  blocked: "Blocked",
  on_leave: "On leave",
};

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
    return <p className="text-lg text-destructive">{failure} Please refresh.</p>;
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

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-3">
        <Link href={`/teams/${teamId}`} className="text-lg underline-offset-4 hover:underline">
          Team settings
        </Link>
        <h1 className="text-5xl font-semibold tracking-tight">{team.name} – Team Board</h1>
        <p className="text-2xl">
          {format(parseISO(today), "EEEE d MMMM yyyy")} · Standup at {team.standupTime} (
          {team.timezone})
        </p>

        <nav aria-label="Lead filter" className="flex flex-wrap items-center gap-2 text-lg">
          <span className="text-muted-foreground">Lead:</span>
          <FilterLink href={`/teams/${teamId}/board`} active={!leadFilter}>
            All leads
          </FilterLink>
          {leads.map((l) => (
            <FilterLink key={l.userId} href={`/teams/${teamId}/board?lead=${l.userId}`} active={leadFilter === l.userId}>
              {l.name}
            </FilterLink>
          ))}
        </nav>

        {canStart ? (
          <ActionForm action={startStandup} label="Start standup" className="flex flex-wrap items-center gap-3">
            <input type="hidden" name="teamId" value={teamId} />
            <input type="hidden" name="leadId" value={leadFilter ?? ""} />
            <Button type="submit" size="lg" className="h-12 px-6 text-lg">
              Start standup{leadName ? ` (${leadName}'s members)` : ""}
            </Button>
          </ActionForm>
        ) : null}
      </div>

      {/* Submission tracker */}
      <section className="flex flex-col gap-3">
        <h2 className="text-3xl font-semibold tracking-tight">
          Updates today: {posted.length} of {members.length} posted
        </h2>
        {members.length === 0 ? (
          <p className="text-lg text-muted-foreground">No members{leadName ? ` for ${leadName}` : ""}.</p>
        ) : (
          <ul className="flex flex-wrap gap-2 text-lg">
            {posted.map((m) => (
              <li key={m.userId}>
                <Badge variant="secondary" className="h-auto py-1 text-base">
                  ✓ {m.name}: Posted · {STATUS_LABEL[updateBy.get(m.userId)!.status]}
                </Badge>
              </li>
            ))}
            {missing.map((m) => (
              <li key={m.userId}>
                <Badge variant="outline" className="h-auto py-1 text-base">
                  {m.name}: Not posted
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Separator />

      {/* Availability, most free hours first */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-3xl font-semibold tracking-tight">Availability this week</h2>
          <p className="text-lg text-muted-foreground">Sorted by free hours, so new work can go to whoever has room.</p>
        </div>
        <ul className="flex flex-col gap-4">
          {sorted.map((m) => {
            const a = availability.get(m.userId);
            return (
              <li key={m.userId} className="flex flex-col gap-2 rounded-lg border p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <Link href={`/people/${m.userId}`} className="text-xl font-semibold underline-offset-4 hover:underline">
                    {m.name}
                  </Link>
                  {a ? (
                    <span className="text-base">
                      Today: <BandLabel band={a.day.band} /> · {pctLabel(a.day.utilisationPct)} ·{" "}
                      {a.day.free >= 0 ? `${roundHours(a.day.free)} h free` : `${roundHours(-a.day.free)} h over`}
                    </span>
                  ) : null}
                </div>
                {a ? (
                  <AvailabilityBar title="Week" availability={a.week} compact />
                ) : (
                  <p className="text-base text-muted-foreground">Availability not available.</p>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <Separator />

      {/* Open blockers with age */}
      <section className="flex flex-col gap-3">
        <h2 className="text-3xl font-semibold tracking-tight">Open blockers ({blockers.length})</h2>
        {blockers.length === 0 ? (
          <p className="text-lg text-muted-foreground">No open blockers on items you can see.</p>
        ) : (
          <Table className="text-lg">
            <TableHeader>
              <TableRow>
                <TableHead className="text-base">Item</TableHead>
                <TableHead className="text-base">Assignee</TableHead>
                <TableHead className="text-base">Blocker</TableHead>
                <TableHead className="text-base">Age</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {blockers.map((b) => {
                const age = blockerAgeDays(b.raisedAt, today, team.timezone);
                return (
                  <TableRow key={b.id}>
                    <TableCell>
                      <Link href={itemHref(b.workItemId)} scroll={false} className="underline-offset-4 hover:underline">
                        <span className="font-mono">{b.itemKey}</span> {b.itemTitle}
                      </Link>
                    </TableCell>
                    <TableCell>{b.assigneeId ? (nameOf.get(b.assigneeId) ?? "Unknown") : "Unassigned"}</TableCell>
                    <TableCell className="whitespace-normal">{b.description}</TableCell>
                    <TableCell>
                      {age >= 1 ? (
                        <span className="font-semibold text-destructive">
                          Overdue blocker · {age} working day{age === 1 ? "" : "s"}
                        </span>
                      ) : (
                        <span>Raised today</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>

      <Separator />

      {/* Stale and overdue items */}
      <section className="flex flex-col gap-3">
        <h2 className="text-3xl font-semibold tracking-tight">Stale and overdue items ({flagged.length})</h2>
        {flagged.length === 0 ? (
          <p className="text-lg text-muted-foreground">Nothing stale or overdue.</p>
        ) : (
          <ul className="flex flex-col divide-y rounded-lg border">
            {flagged.map(({ item, flags }) => (
              <li key={item.id} className="flex flex-col gap-1 p-4">
                <Link href={itemHref(item.id)} scroll={false} className="text-lg font-medium underline-offset-4 hover:underline">
                  <span className="font-mono text-muted-foreground">{item.key}</span> {item.title}
                </Link>
                <span className="text-base text-muted-foreground">
                  {item.assigneeName ?? "Unassigned"} · {stageName(item.stage)} · Due {formatDue(item.dueDate)}
                </span>
                <FlagBadges flags={flags} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <Separator />

      <section className="flex flex-col gap-3">
        <h2 className="text-3xl font-semibold tracking-tight">Recent standups</h2>
        {sessions.length === 0 ? (
          <p className="text-lg text-muted-foreground">No standups yet.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-lg">
            {sessions.map((s) => (
              <li key={s.id}>
                <Link href={`/teams/${teamId}/standup/${s.id}`} className="underline-offset-4 hover:underline">
                  {s.date} · {s.leadId ? `Lead: ${leads.find((l) => l.userId === s.leadId)?.name ?? "Unknown"}` : "All leads"}
                </Link>{" "}
                <span className="text-muted-foreground">{s.endedAt ? "Ended" : "In progress"}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function FilterLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={
        active
          ? "rounded-full bg-primary px-3 py-1 text-primary-foreground"
          : "rounded-full border px-3 py-1 underline-offset-4 hover:underline"
      }
    >
      {children}
    </Link>
  );
}
