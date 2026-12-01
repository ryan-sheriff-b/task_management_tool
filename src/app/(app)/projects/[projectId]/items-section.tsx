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
import { STAGES as STAGE_TONES, StageBadge, StatusBadge } from "@/components/dash/stage-badge";
import { Chip } from "@/components/dash/pill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { WorkItem } from "@/lib/data/items";
import type { ProjectDetail, ProjectMember } from "@/lib/data/projects";
import { effectiveRemaining, roundHours } from "@/lib/domain/availability";
import { dateIn, daysInStage, flagsFor } from "@/lib/domain/flags";
import { STAGES, countsInLoad, isOpen, type ItemStatus, type StageId } from "@/lib/domain/stages";
import { addDaysIso } from "@/lib/domain/dates";
import { cn } from "@/lib/utils";
import { z } from "zod";
import { createItem } from "@/app/(app)/items/actions";
import { SubmitButton } from "@/components/submit-button";

// Project items (FR-ITEM-01) and the phase pipeline with status counts and open hours per phase
// (FR-SDLC-05). Items are edited in the item panel (`?item=<id>`), which applies the same RLS rules.

/** Tasks completed on or after this date count as "Done" in the phase tiles. */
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
    const inPhase = items.filter((i) => i.stage === stage.id);
    const todo = inPhase.filter((i) => i.status === "todo").length;
    const inProgress = inPhase.filter((i) => i.status === "in_progress").length;
    const done = inPhase.filter(
      (i) => i.status === "done" && i.closedAt !== null && dateIn(i.closedAt, timeZone) >= since,
    ).length;
    const hours = inPhase
      .filter((i) => isOpen(i.status))
      .reduce(
        (sum, i) =>
          sum +
          effectiveRemaining({ remainingH: i.remainingH, estimateH: i.estimateH, defaultEstimateH: project.defaultEstimateH })
            .hours,
        0,
      );
    return { stage, todo, inProgress, done, hours };
  });

  // "Piling up": the load-counting phase (2–7) with the most open hours, if it holds ≥ 30% of them.
  const loadRows = rows.filter((r) => r.stage.countsInLoad);
  const loadHours = loadRows.reduce((sum, r) => sum + r.hours, 0);
  const top = loadRows.reduce<(typeof rows)[number] | null>((best, r) => (best === null || r.hours > best.hours ? r : best), null);
  const pilingStage = top && loadHours > 0 && top.hours / loadHours >= 0.3 ? top.stage.id : null;

  return (
    <Panel
      title="Phase pipeline"
      subtitle="Tasks by status in each phase and the hours left on open ones. Done = completed in the last 30 days. Phases 2–7 count toward load."
    >
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
        {rows.map(({ stage, todo, inProgress, done, hours }) => {
          const tone = STAGE_TONES.find((s) => s.n === stage.id)?.tone;
          const piling = stage.id === pilingStage;
          const open = todo + inProgress;
          return (
            <li
              key={stage.id}
              className={cn(
                "flex min-w-0 flex-col gap-2.5 rounded-[10px] border p-3.5",
                piling ? "tone-warning border-(--tone) bg-[color-mix(in_oklch,var(--tone)_12%,transparent)]" : "border-border bg-control",
              )}
            >
              <StageBadge stage={stage.id} />
              <span className="flex items-baseline gap-1.5">
                <span className="num text-2xl leading-none font-semibold tracking-[-0.01em] text-ink">{open}</span>
                <span className="text-xs text-ink-3">open</span>
              </span>
              <span className="num text-xs leading-relaxed text-ink-2">
                To do {todo} · In progress {inProgress} · Done {done}
              </span>
              {stage.countsInLoad ? (
                <>
                  <Meter
                    value={loadHours > 0 ? (hours / loadHours) * 100 : 0}
                    tone={tone}
                    label={`${stage.name}: ${roundHours(hours)} hours left`}
                  />
                  <span className="num text-xs text-ink-3">
                    {roundHours(hours)} h open{piling ? <span className="font-semibold text-ink"> · piling up</span> : null}
                  </span>
                </>
              ) : (
                <span className="num text-xs text-ink-3">{roundHours(hours)} h · not in load</span>
              )}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

export type StatusFilter = "open" | "all" | ItemStatus;

export type ItemFilters = {
  /** One phase, or null for every phase. */
  phase: StageId | null;
  /** "open" = To do + In progress (default), "all", or one status. */
  status: StatusFilter;
  /** A member id, "unassigned", or null for everyone. */
  assignee: string | null;
};

const filterSchema = z.object({
  phase: z.coerce.number().int().min(1).max(7).nullable().catch(null),
  status: z.enum(["open", "all", "todo", "in_progress", "done"]).catch("open"),
  assignee: z.union([z.uuid(), z.literal("unassigned")]).nullable().catch(null),
});

/** Parses `?phase=`, `?status=` and `?assignee=`; anything invalid falls back to the defaults. */
export function parseItemFilters(
  phase: string | undefined,
  status: string | undefined,
  assignee: string | undefined,
): ItemFilters {
  const parsed = filterSchema.parse({ phase: phase || null, status: status || "open", assignee: assignee || null });
  return { ...parsed, phase: parsed.phase as StageId | null };
}

function applyFilters(items: WorkItem[], filters: ItemFilters): WorkItem[] {
  return items.filter((i) => {
    if (filters.phase !== null && i.stage !== filters.phase) return false;
    if (filters.status === "open" && !isOpen(i.status)) return false;
    if (filters.status !== "open" && filters.status !== "all" && i.status !== filters.status) return false;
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
  const open = shown.filter((i) => isOpen(i.status));
  const closed = shown
    .filter((i) => !isOpen(i.status))
    .sort((a, b) => (b.closedAt ?? "").localeCompare(a.closedAt ?? ""));
  const onlyDone = filters.status === "done";
  const filtered = filters.phase !== null || filters.status !== "open" || filters.assignee !== null;

  return (
    <Panel
      title="Work items"
      subtitle="Open a task to change its phase, status or hours and to see its history. Mark a task Done to complete it in its phase; tasks are never deleted."
      padded={false}
      actions={<FilterForm filters={filters} members={members} />}
    >
      {canCreate ? (
        <div className="mx-6 mb-5 rounded-[10px] border border-border bg-control p-4">
          <ActionForm action={createItem} label="Add item" className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 md:grid-cols-3 2xl:grid-cols-4">
            <input type="hidden" name="projectId" value={project.id} />
            <Field label="Title" className="col-span-full">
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
            <Field label="Phase">
              <NativeSelect name="stage" defaultValue="1">
                {STAGES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id} · {s.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Status">
              <NativeSelect name="status" defaultValue="todo">
                <option value="todo">To do</option>
                <option value="in_progress">In progress</option>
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

      {onlyDone ? null : open.length === 0 ? (
        <div className="px-6 pb-6">
          <EmptyState title={filtered ? "No items match these filters." : "No open items."} />
        </div>
      ) : (
        <ItemTable items={open} project={project} today={today} timeZone={timeZone} />
      )}

      {onlyDone ? (
        closed.length === 0 ? (
          <div className="px-6 pb-6">
            <EmptyState title="No completed tasks match these filters." />
          </div>
        ) : (
          <ItemTable items={closed} project={project} today={today} timeZone={timeZone} />
        )
      ) : filters.status === "all" && closed.length > 0 ? (
        <details className="group border-t border-border">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-6 py-3.5 text-[13px] font-medium text-ink-2 transition-colors hover:bg-row-hover hover:text-ink">
            <span>Completed ({closed.length})</span>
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
          <DataTableHead>Phase</DataTableHead>
          <DataTableHead>Status</DataTableHead>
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
                  <StageBadge stage={item.stage} />
                  {isOpen(item.status) ? <span className="num text-xs text-ink-3">{days} working day{days === 1 ? "" : "s"}</span> : null}
                </span>
              </DataTableCell>
              <DataTableCell>
                <StatusBadge status={item.status} />
              </DataTableCell>
              <DataTableCell>{formatDue(item.dueDate)}</DataTableCell>
              <DataTableCell numeric>{isOpen(item.status) ? (item.remainingH ?? item.estimateH ?? "–") : "–"}</DataTableCell>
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
      <Field label="Phase">
        <NativeSelect name="phase" defaultValue={filters.phase === null ? "" : String(filters.phase)} className="w-40">
          <option value="">All phases</option>
          {STAGES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.id} · {s.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Status">
        <NativeSelect name="status" defaultValue={filters.status} className="w-36">
          <option value="open">Open</option>
          <option value="todo">To do</option>
          <option value="in_progress">In progress</option>
          <option value="done">Done</option>
          <option value="all">All, incl. done</option>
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
 * project default) of their open tasks in phases 2–7. Planned load comes from tasks, not from a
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
    if (!item.assigneeId || !countsInLoad(item.stage, item.status)) continue;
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
    <Panel title="Planned hours by member" subtitle="Hours left on open tasks in Requirements to UAT.">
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
