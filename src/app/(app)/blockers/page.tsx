import Link from "next/link";
import { format, parseISO } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { z } from "zod";
import { AutoSubmitSelect } from "@/components/auto-submit-select";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/dash/data-table";
import { EmptyState } from "@/components/dash/empty-state";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";
import { Dot, Pill } from "@/components/dash/pill";
import { StatTile } from "@/components/dash/stat-tile";
import { ItemPanelFromParams } from "@/components/item-panel/item-panel";
import { Button } from "@/components/ui/button";
import { listAllBlockers, type BlockerRow } from "@/lib/data/blockers";
import { DataError } from "@/lib/data/projects";
import { getViewer } from "@/lib/data/viewer";
import { addDaysIso, todayIn } from "@/lib/domain/dates";
import { blockerAgeDays, dateIn } from "@/lib/domain/flags";
import { workingDaysBetween } from "@/lib/domain/working-days";

// Global blockers (FR-BLK-01/02): open blockers across every team and project the viewer can
// see, oldest first, with filters and per-team / per-owner summaries. RLS decides visibility.

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const filtersSchema = z.object({
  view: z.enum(["open", "resolved"]).catch("open"),
  team: z.uuid().or(z.literal("none")).optional().catch(undefined),
  project: z.uuid().optional().catch(undefined),
  age: z.enum(["all", "1", "3"]).catch("all"),
  owner: z.enum(["any", "me", "unowned"]).catch("any"),
});
type Filters = z.infer<typeof filtersSchema>;

const RESOLVED_WINDOW_DAYS = 14;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function BlockersPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const filters = filtersSchema.parse({
    view: first(sp.view),
    team: first(sp.team) || undefined,
    project: first(sp.project) || undefined,
    age: first(sp.age),
    owner: first(sp.owner),
  });

  let content: Awaited<ReturnType<typeof BlockersView>> | null = null;
  let loadError: string | null = null;
  try {
    content = await BlockersView({ filters, item: first(sp.item) });
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    loadError = error.message;
  }
  if (loadError) return <p className="text-sm text-ink">{loadError} Please refresh.</p>;
  return (
    <>
      {content}
      <ItemPanelFromParams searchParams={searchParams} />
    </>
  );
}

function ageLabel(days: number): string {
  return days === 0 ? "Today" : `${days} working day${days === 1 ? "" : "s"}`;
}

async function BlockersView({ filters, item }: { filters: Filters; item?: string }) {
  const viewer = await getViewer();
  const today = todayIn(viewer.timezone);
  const resolvedSince = new Date(`${addDaysIso(today, -RESOLVED_WINDOW_DAYS)}T00:00:00Z`).toISOString();

  const [open, resolved] = await Promise.all([
    listAllBlockers(),
    listAllBlockers({ resolvedSinceIso: resolvedSince }),
  ]);

  const age = (b: BlockerRow) => blockerAgeDays(b.raisedAt, today, viewer.timezone);
  const source = filters.view === "open" ? open : resolved;

  // Filter options come from the data the viewer can already see.
  const teams = new Map<string, string>();
  const projects = new Map<string, string>();
  for (const b of [...open, ...resolved]) {
    for (const t of b.teams) teams.set(t.id, t.name);
    if (b.projectId) projects.set(b.projectId, `${b.projectKey} · ${b.projectName}`);
  }

  const rows = source.filter((b) => {
    if (filters.team === "none" && b.teams.length > 0) return false;
    if (filters.team && filters.team !== "none" && !b.teams.some((t) => t.id === filters.team)) return false;
    if (filters.project && b.projectId !== filters.project) return false;
    if (filters.view === "open" && filters.age !== "all" && age(b) < Number(filters.age)) return false;
    if (filters.owner === "me" && b.ownerId !== viewer.userId) return false;
    if (filters.owner === "unowned" && b.ownerId !== null) return false;
    return true;
  });

  // Stat tiles describe all open blockers the viewer can see (not the filtered list).
  const olderThan1 = open.filter((b) => age(b) >= 1).length;
  const olderThan3 = open.filter((b) => age(b) >= 3).length;
  const lastWeek = addDaysIso(today, -7);
  const resolvedThisWeek = resolved.filter((b) => b.resolvedAt && dateIn(b.resolvedAt, viewer.timezone) >= lastWeek);
  const avgDaysToResolve =
    resolvedThisWeek.length > 0
      ? resolvedThisWeek.reduce(
          (sum, b) =>
            sum +
            workingDaysBetween(dateIn(b.raisedAt, viewer.timezone), dateIn(b.resolvedAt!, viewer.timezone)),
          0,
        ) / resolvedThisWeek.length
      : null;
  const mine = open.filter((b) => b.ownerId === viewer.userId).length;

  // Summaries (open blockers only).
  const byTeam = new Map<string, { name: string; count: number; oldest: number }>();
  for (const b of open) {
    const keys = b.teams.length > 0 ? b.teams : [{ id: "none", name: "No team" }];
    for (const t of keys) {
      const entry = byTeam.get(t.id) ?? { name: t.name, count: 0, oldest: 0 };
      entry.count += 1;
      entry.oldest = Math.max(entry.oldest, age(b));
      byTeam.set(t.id, entry);
    }
  }
  const byOwner = new Map<string, { name: string; count: number; oldest: number }>();
  for (const b of open) {
    const key = b.ownerId ?? "none";
    const entry = byOwner.get(key) ?? { name: b.ownerName ?? "No owner", count: 0, oldest: 0 };
    entry.count += 1;
    entry.oldest = Math.max(entry.oldest, age(b));
    byOwner.set(key, entry);
  }

  // Links keep the current filters (the item panel opens over this page).
  const params = new URLSearchParams();
  if (filters.view !== "open") params.set("view", filters.view);
  if (filters.team) params.set("team", filters.team);
  if (filters.project) params.set("project", filters.project);
  if (filters.age !== "all") params.set("age", filters.age);
  if (filters.owner !== "any") params.set("owner", filters.owner);
  const itemHref = (id: string) => {
    const p = new URLSearchParams(params);
    p.set("item", id);
    return `?${p.toString()}`;
  };
  const teamHref = (id: string) => {
    const p = new URLSearchParams(params);
    p.set("team", id);
    return `?${p.toString()}`;
  };
  const fmtDate = (iso: string) => format(new TZDate(iso, viewer.timezone), "d MMM");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={`${format(parseISO(today), "EEEE, d MMM yyyy")} · All teams and projects you can see`}
        title="Blockers"
        subtitle="Open blockers, oldest first. Age counts working days from the day a blocker was raised."
      />

      <section aria-label="Blocker metrics" className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Open blockers"
          value={open.length}
          meta={mine > 0 ? `${mine} owned by you` : "None owned by you"}
        />
        <StatTile
          label="Older than 1 working day"
          value={olderThan1}
          note={olderThan1 > 0 ? { tone: "critical", text: "Needs a lead's attention" } : undefined}
          meta={olderThan1 === 0 ? "All raised today" : undefined}
        />
        <StatTile
          label="Older than 3 working days"
          value={olderThan3}
          note={olderThan3 > 0 ? { tone: "critical", text: "Escalate" } : undefined}
          meta={olderThan3 === 0 ? "None" : undefined}
        />
        <StatTile
          label="Resolved in the last 7 days"
          value={resolvedThisWeek.length}
          meta={
            avgDaysToResolve === null
              ? "Nothing resolved yet"
              : `Average ${avgDaysToResolve.toFixed(1)} working days to resolve`
          }
        />
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Panel
          padded={false}
          title={filters.view === "open" ? `Open blockers (${rows.length})` : `Resolved in the last ${RESOLVED_WINDOW_DAYS} days (${rows.length})`}
          subtitle="Open an item to resolve its blocker, reassign or change its stage."
          actions={
            <form method="get" action="/blockers" aria-label="Filter blockers" className="flex flex-wrap items-center gap-2">
              {item ? <input type="hidden" name="item" value={item} /> : null}
              <AutoSubmitSelect name="view" defaultValue={filters.view} aria-label="Show" className="h-8 w-32 text-xs">
                <option value="open">Open</option>
                <option value="resolved">Resolved</option>
              </AutoSubmitSelect>
              <AutoSubmitSelect name="team" defaultValue={filters.team ?? ""} aria-label="Team" className="h-8 w-40 text-xs">
                <option value="">All teams</option>
                {[...teams.entries()]
                  .sort((a, b) => a[1].localeCompare(b[1]))
                  .map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                <option value="none">No team</option>
              </AutoSubmitSelect>
              <AutoSubmitSelect name="project" defaultValue={filters.project ?? ""} aria-label="Project" className="h-8 w-44 text-xs">
                <option value="">All projects</option>
                {[...projects.entries()]
                  .sort((a, b) => a[1].localeCompare(b[1]))
                  .map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
              </AutoSubmitSelect>
              {filters.view === "open" ? (
                <AutoSubmitSelect name="age" defaultValue={filters.age} aria-label="Age" className="h-8 w-36 text-xs">
                  <option value="all">Any age</option>
                  <option value="1">1+ working day</option>
                  <option value="3">3+ working days</option>
                </AutoSubmitSelect>
              ) : null}
              <AutoSubmitSelect name="owner" defaultValue={filters.owner} aria-label="Owner" className="h-8 w-32 text-xs">
                <option value="any">Any owner</option>
                <option value="me">Owned by me</option>
                <option value="unowned">No owner</option>
              </AutoSubmitSelect>
              <noscript>
                <Button type="submit" variant="outline" size="sm">
                  Apply
                </Button>
              </noscript>
            </form>
          }
        >
          {rows.length === 0 ? (
            <div className="px-6 pb-6">
              <EmptyState
                title={filters.view === "open" ? "No open blockers match these filters." : "Nothing resolved in this window."}
              />
            </div>
          ) : (
            <DataTable label={filters.view === "open" ? "Open blockers" : "Resolved blockers"}>
              <DataTableHeader>
                <DataTableRow>
                  <DataTableHead>{filters.view === "open" ? "Age" : "Resolved"}</DataTableHead>
                  <DataTableHead>Blocker</DataTableHead>
                  <DataTableHead>Item</DataTableHead>
                  <DataTableHead>Assignee · team</DataTableHead>
                  <DataTableHead>Owner</DataTableHead>
                </DataTableRow>
              </DataTableHeader>
              <DataTableBody>
                {rows.map((b) => {
                  const days = age(b);
                  const openFor = b.resolvedAt
                    ? workingDaysBetween(dateIn(b.raisedAt, viewer.timezone), dateIn(b.resolvedAt, viewer.timezone))
                    : 0;
                  return (
                    <DataTableRow key={b.id} className={!b.resolvedAt && days >= 1 ? "bg-critical/5" : undefined}>
                      <DataTableCell className="whitespace-nowrap align-top">
                        {b.resolvedAt ? (
                          <span className="text-xs text-ink-2">
                            {fmtDate(b.resolvedAt)}
                            <span className="block text-ink-3">open {ageLabel(openFor).toLowerCase()}</span>
                          </span>
                        ) : (
                          <Pill tone={days >= 3 ? "critical" : days >= 1 ? "serious" : "muted"}>{ageLabel(days)}</Pill>
                        )}
                      </DataTableCell>
                      <DataTableCell className="max-w-[320px] whitespace-normal align-top">
                        <span className="font-medium text-ink">{b.description}</span>
                        <span className="block text-xs text-ink-3">
                          <span className="capitalize">{b.category}</span> · raised by {b.raisedByName ?? "someone"} on{" "}
                          {fmtDate(b.raisedAt)}
                          {b.note ? ` · “${b.note}”` : ""}
                        </span>
                      </DataTableCell>
                      <DataTableCell className="max-w-[260px] whitespace-normal align-top">
                        <Link href={itemHref(b.workItemId)} scroll={false} className="font-medium text-accent underline-offset-4 hover:underline">
                          {b.itemKey}
                        </Link>{" "}
                        <span className="text-ink">{b.itemTitle}</span>
                        <span className="block text-xs text-ink-3">{b.projectName}</span>
                      </DataTableCell>
                      <DataTableCell className="align-top">
                        <span className="text-ink">{b.assigneeName ?? "Unassigned"}</span>
                        <span className="block text-xs text-ink-3">
                          {b.teams.length > 0 ? b.teams.map((t) => t.name).join(", ") : "No team"}
                        </span>
                      </DataTableCell>
                      <DataTableCell className="align-top">
                        {b.ownerName ?? <span className="text-ink-3">No owner</span>}
                        {b.ownerId === viewer.userId ? <span className="block text-xs text-ink-3">You</span> : null}
                      </DataTableCell>
                    </DataTableRow>
                  );
                })}
              </DataTableBody>
            </DataTable>
          )}
        </Panel>

        <div className="flex flex-col gap-6">
          <Panel title="By team" subtitle="Open blockers and the oldest one per team">
            {byTeam.size === 0 ? (
              <p className="text-sm text-ink-3">No open blockers.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {[...byTeam.entries()]
                  .sort((a, b) => b[1].oldest - a[1].oldest || b[1].count - a[1].count)
                  .map(([id, t]) => (
                    <li key={id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                      <Link href={teamHref(id)} className="text-accent underline-offset-4 hover:underline">
                        {t.name}
                      </Link>
                      <span className="text-right text-xs">
                        <span className="text-ink">{t.count} open</span>
                        <span className="flex items-center justify-end gap-1.5 text-ink-2">
                          {t.oldest >= 1 ? <Dot tone="critical" /> : null}
                          oldest {ageLabel(t.oldest).toLowerCase()}
                        </span>
                      </span>
                    </li>
                  ))}
              </ul>
            )}
          </Panel>

          <Panel title="By owner" subtitle="Who is expected to unblock">
            {byOwner.size === 0 ? (
              <p className="text-sm text-ink-3">No open blockers.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {[...byOwner.entries()]
                  .sort((a, b) => b[1].count - a[1].count)
                  .map(([id, o]) => (
                    <li key={id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                      <span className={id === "none" ? "text-ink-3" : "text-ink"}>
                        {o.name}
                        {id === viewer.userId ? " (you)" : ""}
                      </span>
                      <span className="text-right text-xs">
                        <span className="text-ink">{o.count} open</span>
                        <span className="flex items-center justify-end gap-1.5 text-ink-2">
                          {o.oldest >= 1 ? <Dot tone="critical" /> : null}
                          oldest {ageLabel(o.oldest).toLowerCase()}
                        </span>
                      </span>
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
