import Link from "next/link";
import { PagedDataTable } from "@/components/dash/paged-data-table";
import { format, parseISO } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { z } from "zod";
import { AutoSubmitSelect } from "@/components/auto-submit-select";
import { DataTableCell, DataTableHead, DataTableHeader, DataTableRow } from "@/components/dash/data-table";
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
import { COMPANY_TIME_ZONE, addDaysIso, companyToday } from "@/lib/domain/dates";
import { blockerAgeDays, dateIn } from "@/lib/domain/flags";
import { workingDaysBetween } from "@/lib/domain/working-days";
import { DEFAULT_PAGE_SIZE, parsePageRequest, slicePage, type PageRequest } from "@/lib/domain/paging";
import { getHolidaySet } from "@/lib/data/holidays";

// Global blockers (FR-BLK-01/02): open blockers across every project the viewer can see, oldest
// first, with filters and per-project / per-assignee summaries. RLS decides visibility. The task's
// assignee is the person responsible for a blocker (they may resolve it, migration 0029); the
// separate blocker owner is not used.

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const filtersSchema = z.object({
  view: z.enum(["open", "resolved"]).catch("open"),
  project: z.uuid().optional().catch(undefined),
  age: z.enum(["all", "1", "3"]).catch("all"),
  assignee: z.enum(["any", "me", "unassigned"]).catch("any"),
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
    project: first(sp.project) || undefined,
    age: first(sp.age),
    assignee: first(sp.assignee),
  });

  let content: Awaited<ReturnType<typeof BlockersView>> | null = null;
  let loadError: string | null = null;
  try {
    content = await BlockersView({ filters, item: first(sp.item), pageReq: parsePageRequest(first(sp.page), first(sp.size)) });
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

async function BlockersView({ filters, item, pageReq }: { filters: Filters; item?: string; pageReq: PageRequest }) {
  const viewer = await getViewer();
  const today = companyToday();
  const resolvedSince = new Date(`${addDaysIso(today, -RESOLVED_WINDOW_DAYS)}T00:00:00Z`).toISOString();

  const [open, resolved, holidays] = await Promise.all([
    listAllBlockers(),
    listAllBlockers({ resolvedSinceIso: resolvedSince }),
    getHolidaySet(),
  ]);

  // Working days skip weekends and company holidays (FR-TEAM-04).
  const age = (b: BlockerRow) => blockerAgeDays(b.raisedAt, today, COMPANY_TIME_ZONE, holidays);
  const source = filters.view === "open" ? open : resolved;

  // Filter options come from the data the viewer can already see.
  const projects = new Map<string, string>();
  for (const b of [...open, ...resolved]) {
    if (b.projectId) projects.set(b.projectId, `${b.projectKey} · ${b.projectName}`);
  }

  const rows = source.filter((b) => {
    if (filters.project && b.projectId !== filters.project) return false;
    if (filters.view === "open" && filters.age !== "all" && age(b) < Number(filters.age)) return false;
    if (filters.assignee === "me" && b.assigneeId !== viewer.userId) return false;
    if (filters.assignee === "unassigned" && b.assigneeId !== null) return false;
    return true;
  });

  // Stat tiles describe all open blockers the viewer can see (not the filtered list).
  const olderThan1 = open.filter((b) => age(b) >= 1).length;
  const olderThan3 = open.filter((b) => age(b) >= 3).length;
  const lastWeek = addDaysIso(today, -7);
  const resolvedThisWeek = resolved.filter((b) => b.resolvedAt && dateIn(b.resolvedAt, COMPANY_TIME_ZONE) >= lastWeek);
  const avgDaysToResolve =
    resolvedThisWeek.length > 0
      ? resolvedThisWeek.reduce(
          (sum, b) =>
            sum +
            workingDaysBetween(dateIn(b.raisedAt, COMPANY_TIME_ZONE), dateIn(b.resolvedAt!, COMPANY_TIME_ZONE), holidays),
          0,
        ) / resolvedThisWeek.length
      : null;
  const mine = open.filter((b) => b.assigneeId === viewer.userId).length;

  // Summaries (open blockers only).
  const byProject = new Map<string, { name: string; count: number; oldest: number }>();
  for (const b of open) {
    const entry = byProject.get(b.projectId) ?? { name: `${b.projectKey} · ${b.projectName}`, count: 0, oldest: 0 };
    entry.count += 1;
    entry.oldest = Math.max(entry.oldest, age(b));
    byProject.set(b.projectId, entry);
  }
  const byAssignee = new Map<string, { name: string; count: number; oldest: number }>();
  for (const b of open) {
    const key = b.assigneeId ?? "none";
    const entry = byAssignee.get(key) ?? { name: b.assigneeName ?? "Unassigned tasks", count: 0, oldest: 0 };
    entry.count += 1;
    entry.oldest = Math.max(entry.oldest, age(b));
    byAssignee.set(key, entry);
  }

  // Links keep the current filters (the item panel opens over this page).
  const params = new URLSearchParams();
  if (filters.view !== "open") params.set("view", filters.view);
  if (filters.project) params.set("project", filters.project);
  if (filters.age !== "all") params.set("age", filters.age);
  if (filters.assignee !== "any") params.set("assignee", filters.assignee);
  const itemHref = (id: string) => {
    const p = new URLSearchParams(params);
    if (pageReq.page > 1) p.set("page", String(pageReq.page));
    if (pageReq.size !== DEFAULT_PAGE_SIZE) p.set("size", String(pageReq.size));
    p.set("item", id);
    return `?${p.toString()}`;
  };
  const projectHref = (id: string) => {
    const p = new URLSearchParams(params);
    p.set("project", id);
    return `?${p.toString()}`;
  };
  // Age is counted in working days (company time zone, minus holidays), so filtering happens here; only the
  // requested page of rows is rendered and sent (server-side pagination).
  const page = slicePage(rows, pageReq);
  const fmtDate = (iso: string) => format(new TZDate(iso, viewer.timezone), "d MMM");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={`${format(parseISO(today), "EEEE, d MMM yyyy")} · All projects you can see`}
        title="Blockers"
        subtitle="Open blockers, oldest first. Age counts working days from the day a blocker was raised."
      />

      <section aria-label="Blocker metrics" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile
          compact
          label="Open blockers"
          value={open.length}
          meta={mine > 0 ? `${mine} on your tasks` : "None on your tasks"}
        />
        <StatTile
          compact
          label="Older than 1 working day"
          value={olderThan1}
          note={olderThan1 > 0 ? { tone: "critical", text: "Needs a lead's attention" } : undefined}
          meta={olderThan1 === 0 ? "All raised today" : undefined}
        />
        <StatTile
          compact
          label="Older than 3 working days"
          value={olderThan3}
          note={olderThan3 > 0 ? { tone: "critical", text: "Escalate" } : undefined}
          meta={olderThan3 === 0 ? "None" : undefined}
        />
        <StatTile
          compact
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
          subtitle="Open an item to resolve its blocker, reassign it or change its phase or status."
          actions={
            <form method="get" action="/blockers" aria-label="Filter blockers" className="flex flex-wrap items-center gap-2">
              {item ? <input type="hidden" name="item" value={item} /> : null}
              <AutoSubmitSelect name="view" defaultValue={filters.view} aria-label="Show" className="h-8 w-32 text-xs">
                <option value="open">Open</option>
                <option value="resolved">Resolved</option>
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
              <AutoSubmitSelect name="assignee" defaultValue={filters.assignee} aria-label="Assignee" className="h-8 w-40 text-xs">
                <option value="any">Any assignee</option>
                <option value="me">On my tasks</option>
                <option value="unassigned">Unassigned tasks</option>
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
            <PagedDataTable
              label={filters.view === "open" ? "Open blockers" : "Resolved blockers"}
              paging={{
                basePath: "/blockers",
                params: Object.fromEntries(params),
                page: page.page,
                size: page.size,
                total: page.total,
              }}
              header={
                <DataTableHeader>
                <DataTableRow>
                  <DataTableHead>{filters.view === "open" ? "Age" : "Resolved"}</DataTableHead>
                  <DataTableHead>Blocker</DataTableHead>
                  <DataTableHead>Item</DataTableHead>
                  <DataTableHead>Assignee</DataTableHead>
                </DataTableRow>
              </DataTableHeader>
              }
              rows={page.rows.map((b) => {
                  const days = age(b);
                  const openFor = b.resolvedAt
                    ? workingDaysBetween(dateIn(b.raisedAt, COMPANY_TIME_ZONE), dateIn(b.resolvedAt, COMPANY_TIME_ZONE), holidays)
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
                        <Link href={itemHref(b.workItemId)} scroll={false} className="font-medium text-focus underline-offset-4 hover:underline">
                          {b.itemKey}
                        </Link>{" "}
                        <span className="text-ink">{b.itemTitle}</span>
                        <span className="block text-xs text-ink-3">{b.projectName}</span>
                      </DataTableCell>
                      <DataTableCell className="align-top">
                        <span className={b.assigneeName ? "text-ink" : "text-ink-3"}>{b.assigneeName ?? "Unassigned"}</span>
                        {b.assigneeId === viewer.userId ? <span className="block text-xs text-ink-3">You</span> : null}
                        <span className="block text-xs text-ink-3">{b.projectKey}</span>
                      </DataTableCell>
                    </DataTableRow>
                  );
                })}
            />
          )}
        </Panel>

        <div className="flex flex-col gap-6">
          <Panel title="By project" subtitle="Open blockers and the oldest one per project">
            {byProject.size === 0 ? (
              <p className="text-sm text-ink-3">No open blockers.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {[...byProject.entries()]
                  .sort((a, b) => b[1].oldest - a[1].oldest || b[1].count - a[1].count)
                  .map(([id, t]) => (
                    <li key={id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                      <Link href={projectHref(id)} className="text-focus underline-offset-4 hover:underline">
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

          <Panel title="By assignee" subtitle="Whose tasks are blocked (the assignee can resolve)">
            {byAssignee.size === 0 ? (
              <p className="text-sm text-ink-3">No open blockers.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {[...byAssignee.entries()]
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
