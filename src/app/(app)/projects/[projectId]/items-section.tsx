import { format, parseISO } from "date-fns";
import { Avatar } from "@/components/dash/avatar";
import { Panel } from "@/components/dash/panel";
import type { WorkItem } from "@/lib/data/items";
import type { ProjectDetail, ProjectMember } from "@/lib/data/projects";
import { canEditItem, type Viewer } from "@/lib/data/viewer";
import { effectiveRemaining, roundHours } from "@/lib/domain/availability";
import { addDaysIso } from "@/lib/domain/dates";
import { dateIn, daysInStage, flagsFor } from "@/lib/domain/flags";
import { countsInLoad, isOpen } from "@/lib/domain/stages";
import { AddItemDrawer } from "./add-item-drawer";
import { PhaseBoard, type BoardCard } from "./phase-board";

// Project work items (FR-ITEM-01) on the phase board, with status counts and open hours per phase
// (FR-SDLC-05). Items are edited in the item panel (`?item=<id>`), which applies the same RLS rules.

/** Tasks completed on or after this date count as "Done" in the phase tiles. */
export function doneSince(today: string): string {
  return addDaysIso(today, -30);
}

/**
 * The phase board (FR-SDLC-05, FR-ITEM-02): open tasks as cards in one column per phase, with
 * status counts, done-in-30-days and open hours per phase. Cards are dragged between phases.
 */
export function PhaseBoardPanel({
  project,
  items,
  members,
  viewer,
  today,
  timeZone,
  canCreate,
  basePath,
  params,
}: {
  project: ProjectDetail;
  items: WorkItem[];
  members: ProjectMember[];
  viewer: Viewer;
  today: string;
  timeZone: string;
  canCreate: boolean;
  basePath: string;
  params: Record<string, string>;
}) {
  const since = doneSince(today);
  const doneByStage: Record<number, number> = {};
  for (const i of items) {
    if (i.status === "done" && i.closedAt !== null && dateIn(i.closedAt, timeZone) >= since) {
      doneByStage[i.stage] = (doneByStage[i.stage] ?? 0) + 1;
    }
  }
  const cards: BoardCard[] = items
    .filter((i) => isOpen(i.status))
    .sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || a.key.localeCompare(b.key, undefined, { numeric: true }))
    .map((i) => {
      const { hours, estimateMissing } = effectiveRemaining({
        remainingH: i.remainingH,
        estimateH: i.estimateH,
        defaultEstimateH: project.defaultEstimateH,
      });
      const q = new URLSearchParams(params);
      q.set("item", i.id);
      return {
        id: i.id,
        key: i.key,
        title: i.title,
        assigneeName: i.assigneeName,
        stage: i.stage,
        status: i.status,
        hours,
        estimateMissing,
        dueLabel: i.dueDate ? format(parseISO(i.dueDate), "d MMM") : null,
        flags: flagsFor(i, project, today, timeZone),
        daysInPhase: daysInStage(i.stageSince, today, timeZone),
        editable: canEditItem(viewer, { projectId: i.projectId, assigneeId: i.assigneeId }),
        href: `${basePath}?${q.toString()}`,
      };
    });

  return (
    <Panel
      title="Phase board"
      subtitle="Drag a task card to another phase to move it; click a card to open it. Done = completed in the last 30 days. Phases 2–7 count toward load."
      padded={false}
      actions={canCreate ? <AddItemDrawer projectId={project.id} members={members} today={today} /> : undefined}
    >
      <PhaseBoard
        cards={cards}
        doneByStage={doneByStage}
        projectId={project.id}
        members={members.map((m) => ({ userId: m.userId, name: m.name }))}
        today={today}
        canCreate={canCreate}
      />
    </Panel>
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
    <Panel title="Planned hours by member" subtitle="Estimated hours of open tasks in Requirements to UAT.">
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
