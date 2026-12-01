import { format, parseISO } from "date-fns";
import { Avatar } from "@/components/dash/avatar";
import { Panel } from "@/components/dash/panel";
import { PROJECT_DONE_LIMIT, type WorkItem } from "@/lib/data/items";
import type { ProjectDetail, ProjectMember } from "@/lib/data/projects";
import { canEditItem, type Viewer } from "@/lib/data/viewer";
import { effectiveRemaining, roundHours } from "@/lib/domain/availability";
import { dateIn, daysInStage, flagsFor } from "@/lib/domain/flags";
import { countsInLoad, isOpen } from "@/lib/domain/stages";
import { AddItemDrawer } from "./add-item-drawer";
import { PhaseBoard, type BoardCard } from "./phase-board";

// Project work items (FR-ITEM-01) on the phase board, with status counts and open hours per phase
// (FR-SDLC-05). Items are edited in the item panel (`?item=<id>`), which applies the same RLS rules.

/**
 * The phase board (FR-SDLC-05, FR-ITEM-02): every task as a card in its phase column – open tasks
 * first, then completed ones (the PROJECT_DONE_LIMIT most recent) – with status counts and open
 * hours per phase. Open cards move between phases by drag and drop or the ‹ › buttons; completed
 * cards can be reopened.
 */
export function PhaseBoardPanel({
  project,
  items,
  members,
  viewer,
  today,
  timeZone,
  holidays = new Set(),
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
  /** Company holidays (FR-TEAM-04): not working days for stale flags and day counts. */
  holidays?: ReadonlySet<string>;
  canCreate: boolean;
  basePath: string;
  params: Record<string, string>;
}) {
  const doneCount = items.filter((i) => !isOpen(i.status)).length;
  const cards: BoardCard[] = [...items]
    .sort(
      (a, b) =>
        Number(!isOpen(a.status)) - Number(!isOpen(b.status)) ||
        (isOpen(a.status)
          ? (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999")
          : (b.closedAt ?? "").localeCompare(a.closedAt ?? "")) ||
        a.key.localeCompare(b.key, undefined, { numeric: true }),
    )
    .map((i) => {
      const done = !isOpen(i.status);
      // Open tasks count their planned hours; completed ones show the estimate they had.
      const { hours, estimateMissing } = done
        ? { hours: i.estimateH ?? 0, estimateMissing: false }
        : effectiveRemaining({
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
        closedLabel: done && i.closedAt ? format(parseISO(dateIn(i.closedAt, timeZone)), "d MMM") : null,
        flags: flagsFor(i, project, today, timeZone, holidays),
        daysInPhase: daysInStage(i.stageSince, today, timeZone, holidays),
        editable: canEditItem(viewer, { projectId: i.projectId, assigneeId: i.assigneeId, projectArchived: i.projectArchived }),
        href: `${basePath}?${q.toString()}`,
      };
    });

  return (
    <Panel
      title="Phase board"
      subtitle={`Drag a card, or use ‹ ›, to move a task to the previous or next phase; click a card to open it. Completed tasks can be reopened.${
        doneCount >= PROJECT_DONE_LIMIT ? ` Showing the ${PROJECT_DONE_LIMIT} most recently completed tasks.` : ""
      } Phases 2–7 count toward load.`}
      padded={false}
      actions={canCreate ? <AddItemDrawer projectId={project.id} members={members} today={today} /> : undefined}
    >
      <PhaseBoard
        cards={cards}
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
