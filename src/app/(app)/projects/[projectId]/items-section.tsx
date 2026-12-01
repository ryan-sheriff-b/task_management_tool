import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { FlagBadges, formatDue } from "@/components/bucket/bucket-list";
import { Avatar } from "@/components/dash/avatar";
import { DataTable, DataTableBody, DataTableCell, DataTableHead, DataTableHeader, DataTableRow } from "@/components/dash/data-table";
import { EmptyState } from "@/components/dash/empty-state";
import { Meter } from "@/components/dash/meter";
import { Panel } from "@/components/dash/panel";
import { STAGES as STAGE_TONES, StageBadge } from "@/components/dash/stage-badge";
import { Chip } from "@/components/dash/pill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { WorkItem } from "@/lib/data/items";
import type { ProjectDetail, ProjectMember } from "@/lib/data/projects";
import { effectiveRemaining, roundHours } from "@/lib/domain/availability";
import { dateIn, daysInStage, flagsFor } from "@/lib/domain/flags";
import { STAGES, countsInLoad } from "@/lib/domain/stages";
import { addDaysIso } from "@/lib/domain/dates";
import { cn } from "@/lib/utils";
import { z } from "zod";
import { createItem } from "@/app/(app)/items/actions";
import { SubmitButton } from "@/components/submit-button";

// Project items (FR-ITEM-01) and stage counts with hours per stage (FR-SDLC-05).
// Items are edited in the item panel (`?item=<id>`), which applies the same RLS rules.

/** Done items closed on or after this date count in the Done tile. */
export function doneSince(today: string): string {
  return addDaysIso(today, -30);
}

export function StageCounts({
  project,
  items,
  today,
  timeZone,
}: {
  project: ProjectDetail;
  items: WorkItem[];
  today: string;
  timeZone: string;
}) {
  const since = doneSince(today);
  const rows = STAGES.map((stage) => {
    const inStage =
      stage.id === 8
        ? items.filter((i) => i.stage === 8 && i.closedAt !== null && dateIn(i.closedAt, timeZone) >= since)
        : items.filter((i) => i.stage === stage.id);
    const hours = inStage.reduce(
      (sum, i) =>
        stage.id === 8
          ? sum
          : sum +
            effectiveRemaining({ remainingH: i.remainingH, estimateH: i.estimateH, defaultEstimateH: project.defaultEstimateH })
              .hours,
      0,
    );
    return { stage, count: inStage.length, hours };
  });

  // "Piling up": the load-counting stage (2–7) with the most hours, if it holds ≥ 30% of them.
  const loadRows = rows.filter((r) => countsInLoad(r.stage.id));
  const loadHours = loadRows.reduce((sum, r) => sum + r.hours, 0);
  const top = loadRows.reduce<(typeof rows)[number] | null>((best, r) => (best === null || r.hours > best.hours ? r : best), null);
  const pilingStage = top && loadHours > 0 && top.hours / loadHours >= 0.3 ? top.stage.id : null;

  return (
    <Panel title="SDLC pipeline" subtitle="Items and remaining hours in each stage. Stages 2–7 count toward load.">
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
        {rows.map(({ stage, count, hours }) => {
          const tone = STAGE_TONES.find((s) => s.n === stage.id)?.tone;
          const piling = stage.id === pilingStage;
          return (
            <li
              key={stage.id}
              className={cn(
                "flex min-w-0 flex-col gap-2.5 rounded-[10px] border p-3.5",
                piling ? "tone-warning border-(--tone) bg-[color-mix(in_oklch,var(--tone)_12%,transparent)]" : "border-border bg-control",
              )}
            >
              <StageBadge stage={stage.id} />
              <span className="num text-2xl leading-none font-semibold tracking-[-0.01em] text-ink">{count}</span>
              {stage.id === 8 ? (
                <span className="text-xs text-ink-3">last 30 days</span>
              ) : stage.id === 1 ? (
                <span className="text-xs text-ink-3">not in load</span>
              ) : (
                <>
                  <Meter
                    value={loadHours > 0 ? (hours / loadHours) * 100 : 0}
                    tone={tone}
                    label={`${stage.name}: ${roundHours(hours)} hours left`}
                  />
                  <span className="num text-xs text-ink-3">
                    {roundHours(hours)} h{piling ? <span className="font-semibold text-ink"> · piling up</span> : null}
                  </span>
                </>
              )}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

export type ItemFilters = {
  /** "open" = stages 1–7, "all", or one stage. */
  stage: "open" | "all" | number;
  /** A member id, "unassigned", or null for everyone. */
  assignee: string | null;
};

const filterSchema = z.object({
  stage: z
    .union([z.enum(["open", "all"]), z.coerce.number().int().min(1).max(8)])
    .catch("open"),
  assignee: z.union([z.uuid(), z.literal("unassigned")]).nullable().catch(null),
});

/** Parses `?stage=` and `?assignee=`; anything invalid falls back to the defaults. */
export function parseItemFilters(stage: string | undefined, assignee: string | undefined): ItemFilters {
  return filterSchema.parse({ stage: stage || "open", assignee: assignee || null });
}

function applyFilters(items: WorkItem[], filters: ItemFilters): WorkItem[] {
  return items.filter((i) => {
    if (filters.stage === "open" && i.stage === 8) return false;
    if (typeof filters.stage === "number" && i.stage !== filters.stage) return false;
    if (filters.assignee === "unassigned" && i.assigneeId !== null) return false;
    if (filters.assignee && filters.assignee !== "unassigned" && i.assigneeId !== filters.assignee) return false;
    return true;
  });
}

export function ItemsSection({
  project,
  items,
  members,
  canCreate,
  today,
  timeZone,
  filters,
}: {
  project: ProjectDetail;
  items: WorkItem[];
  members: ProjectMember[];
  canCreate: boolean;
  today: string;
  timeZone: string;
  filters: ItemFilters;
}) {
  const shown = applyFilters(items, filters);
  const open = shown.filter((i) => i.stage < 8);
  const closed = shown.filter((i) => i.stage === 8);
  const filtered = filters.stage !== "open" || filters.assignee !== null;

  return (
    <Panel
      title="Work items"
      subtitle="Open an item to change its stage or hours and to see its history. Items are never deleted; close them by moving them to Done."
      padded={false}
      actions={<FilterForm filters={filters} members={members} />}
    >
      {canCreate ? (
        <div className="mx-6 mb-5 rounded-[10px] border border-border bg-control p-4">
          <ActionForm action={createItem} label="Add item" className="grid grid-cols-2 items-end gap-3 xl:grid-cols-[minmax(0,1fr)_8rem_minmax(0,10rem)_minmax(0,10rem)_6.5rem_9.5rem_minmax(0,9rem)_auto]">
            <input type="hidden" name="projectId" value={project.id} />
            <Field label="Title" className="col-span-2 xl:col-span-1">
              <Input name="title" required maxLength={300} />
            </Field>
            <Field label="Type">
              <NativeSelect name="type" defaultValue="task">
                <option value="story">Story</option>
                <option value="bug">Bug</option>
                <option value="task">Task</option>
                <option value="support">Support</option>
              </NativeSelect>
            </Field>
            <Field label="Assignee">
              <NativeSelect name="assigneeId" defaultValue="">
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Stage">
              <NativeSelect name="stage" defaultValue="1">
                {STAGES.filter((s) => s.id < 8).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Estimate (h)">
              <Input name="estimateH" type="number" min="0" step="0.25" />
            </Field>
            <Field label="Due date">
              <Input name="dueDate" type="date" />
            </Field>
            <Field label="External ref">
              <Input name="externalRef" maxLength={100} />
            </Field>
            <SubmitButton className="col-span-2 xl:col-span-1">
              Add item
            </SubmitButton>
          </ActionForm>
        </div>
      ) : null}

      {filters.stage === 8 ? null : open.length === 0 ? (
        <div className="px-6 pb-6">
          <EmptyState title={filtered ? "No items match these filters." : "No open items."} />
        </div>
      ) : (
        <ItemTable items={open} project={project} today={today} timeZone={timeZone} />
      )}

      {filters.stage === 8 ? (
        closed.length === 0 ? (
          <div className="px-6 pb-6">
            <EmptyState title="No closed items match these filters." />
          </div>
        ) : (
          <ItemTable items={closed} project={project} today={today} timeZone={timeZone} />
        )
      ) : closed.length > 0 ? (
        <details className="group border-t border-border">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-6 py-3.5 text-[13px] font-medium text-ink-2 transition-colors hover:bg-row-hover hover:text-ink">
            <span>Closed ({closed.length})</span>
            <span aria-hidden="true" className="text-xs text-ink-3 group-open:hidden">Show</span>
            <span aria-hidden="true" className="hidden text-xs text-ink-3 group-open:inline">Hide</span>
          </summary>
          <ItemTable items={closed} project={project} today={today} timeZone={timeZone} />
        </details>
      ) : null}
    </Panel>
  );
}

function ItemTable({
  items,
  project,
  today,
  timeZone,
}: {
  items: WorkItem[];
  project: ProjectDetail;
  today: string;
  timeZone: string;
}) {
  return (
    <DataTable label="Work items">
      <DataTableHeader>
        <DataTableRow>
          <DataTableHead className="pl-6">Item</DataTableHead>
          <DataTableHead>Assignee</DataTableHead>
          <DataTableHead>Stage</DataTableHead>
          <DataTableHead>Due</DataTableHead>
          <DataTableHead numeric>Hours left</DataTableHead>
          <DataTableHead className="pr-6">Flags</DataTableHead>
        </DataTableRow>
      </DataTableHeader>
      <DataTableBody>
        {items.map((item) => {
          const days = daysInStage(item.stageSince, today, timeZone);
          return (
            <DataTableRow key={item.id}>
              <DataTableCell className="pl-6 whitespace-normal">
                <div className="flex min-w-0 items-start gap-2.5">
                  <Chip className="mt-px shrink-0 font-mono text-[11px]">{item.key}</Chip>
                  <Link href={`?item=${item.id}`} scroll={false} className="min-w-0 font-medium text-ink underline-offset-4 hover:underline">
                    {item.title}
                  </Link>
                </div>
              </DataTableCell>
              <DataTableCell>
                {item.assigneeName ? (
                  <span className="flex items-center gap-2">
                    <Avatar name={item.assigneeName} size="sm" />
                    <span className="text-ink">{item.assigneeName}</span>
                  </span>
                ) : (
                  <span className="text-ink-3">Unassigned</span>
                )}
              </DataTableCell>
              <DataTableCell>
                <span className="flex flex-col items-start gap-1">
                  <StageBadge stage={item.stage as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8} />
                  {item.stage < 8 ? <span className="num text-xs text-ink-3">{days} working day{days === 1 ? "" : "s"}</span> : null}
                </span>
              </DataTableCell>
              <DataTableCell>{formatDue(item.dueDate)}</DataTableCell>
              <DataTableCell numeric>{item.remainingH ?? item.estimateH ?? "–"}</DataTableCell>
              <DataTableCell className="pr-6 whitespace-normal">
                <FlagBadges flags={flagsFor(item, project, today, timeZone)} />
              </DataTableCell>
            </DataTableRow>
          );
        })}
      </DataTableBody>
    </DataTable>
  );
}

/** GET form: works without JS, keeps the URL shareable. `tab` is the default, so it is omitted. */
function FilterForm({ filters, members }: { filters: ItemFilters; members: ProjectMember[] }) {
  return (
    <form method="get" role="search" aria-label="Filter work items" className="flex flex-wrap items-end gap-2">
      <Field label="Stage">
        <NativeSelect name="stage" defaultValue={String(filters.stage)} className="w-36">
          <option value="open">All open</option>
          <option value="all">All, incl. done</option>
          {STAGES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.id} · {s.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Assignee">
        <NativeSelect name="assignee" defaultValue={filters.assignee ?? ""} className="w-40">
          <option value="">Everyone</option>
          <option value="unassigned">Unassigned</option>
          {members.map((m) => (
            <option key={m.userId} value={m.userId}>
              {m.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Button type="submit" variant="outline">
        Apply
      </Button>
    </form>
  );
}

/**
 * Planned hours per member on this project: effective remaining hours (remaining → estimate →
 * project default) of their open items in stages 2–7. Planned load comes from tasks, not from a
 * manual allocation %; capacity and the 80% limit are applied elsewhere.
 */
export function PlannedHoursByMember({
  project,
  members,
  items,
}: {
  project: ProjectDetail;
  members: ProjectMember[];
  items: WorkItem[];
}) {
  const nameOf = new Map(members.map((m) => [m.userId, m.name]));
  const byUser = new Map<string, { hours: number; count: number }>();
  for (const item of items) {
    if (!item.assigneeId || !countsInLoad(item.stage)) continue;
    const { hours } = effectiveRemaining({
      remainingH: item.remainingH,
      estimateH: item.estimateH,
      defaultEstimateH: project.defaultEstimateH,
    });
    const entry = byUser.get(item.assigneeId) ?? { hours: 0, count: 0 };
    entry.hours += hours;
    entry.count += 1;
    byUser.set(item.assigneeId, entry);
  }
  const rows = [...byUser.entries()]
    .map(([userId, v]) => ({ userId, ...v, name: nameOf.get(userId) ?? "Former member" }))
    .sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name));

  return (
    <Panel title="Planned hours by member" subtitle="Hours left on open items in Requirements to UAT.">
      {rows.length === 0 ? (
        <p className="text-[13px] text-ink-3">No planned work on open items.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {rows.map((r) => (
            <li key={r.userId} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
              <span className="flex min-w-0 items-center gap-2">
                <Avatar name={r.name} size="sm" />
                <span className="truncate text-ink">{r.name}</span>
              </span>
              <span className="text-right">
                <span className="num font-semibold text-ink">{roundHours(r.hours)} h</span>
                <span className="block text-xs text-ink-3">
                  {r.count} item{r.count === 1 ? "" : "s"}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
