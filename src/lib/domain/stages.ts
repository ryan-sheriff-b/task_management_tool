// Phases and task status (migration 0016, 2 Dec 2026). FR-SDLC-01..05, FR-ITEM-02.
//
// PHASES (shown as "Phase" in the app; stored in work_items.stage):
//   1 Backlog (not yet planned) · 2 Requirements · 3 Design · 4 Development · 5 Code review
//   6 QA / Testing · 7 UAT
// STATUS inside the phase: todo → in_progress → done. "done" completes the task in its phase.
// The old stage 8 "Done" is retired; it can still appear in old history events.

export type StageId = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type ItemStatus = "todo" | "in_progress" | "done";

export const BACKLOG: StageId = 1;

export const STAGES: ReadonlyArray<{ id: StageId; name: string; countsInLoad: boolean }> = [
  { id: 1, name: "Backlog", countsInLoad: false },
  { id: 2, name: "Requirements", countsInLoad: true },
  { id: 3, name: "Design", countsInLoad: true },
  { id: 4, name: "Development", countsInLoad: true },
  { id: 5, name: "Code review", countsInLoad: true },
  { id: 6, name: "QA / Testing", countsInLoad: true },
  { id: 7, name: "UAT", countsInLoad: true },
];

export const STATUSES: ReadonlyArray<{ id: ItemStatus; name: string }> = [
  { id: "todo", name: "To do" },
  { id: "in_progress", name: "In progress" },
  { id: "done", name: "Done" },
];

export function isStageId(value: number): value is StageId {
  return Number.isInteger(value) && value >= 1 && value <= 7;
}

/** Phase name; 8 = the retired "Done" stage found in old history. */
export function stageName(stage: number): string {
  if (stage === 8) return "Done";
  return STAGES.find((s) => s.id === stage)?.name ?? `Phase ${stage}`;
}

export function statusName(status: string): string {
  return STATUSES.find((s) => s.id === status)?.name ?? status;
}

export function isOpen(status: ItemStatus | string): boolean {
  return status !== "done";
}

/**
 * Counts toward planned hours: an unfinished task in a real phase (2–7). Backlog is not planned
 * yet; done tasks have nothing left. With no status (old callers), only the phase is checked.
 */
export function countsInLoad(stage: number, status?: ItemStatus | string): boolean {
  return stage >= 2 && stage <= 7 && (status === undefined || status !== "done");
}

export function nextStage(stage: number): StageId | null {
  return stage < 7 && isStageId(stage + 1) ? ((stage + 1) as StageId) : null;
}

export function previousStage(stage: number): StageId | null {
  return stage > 1 && isStageId(stage - 1) ? ((stage - 1) as StageId) : null;
}

/** One-click status changes offered for a task: Start, Done, back to To do, Reopen. */
export function statusActions(status: ItemStatus): { to: ItemStatus; label: string }[] {
  if (status === "todo") return [{ to: "in_progress", label: "Start" }, { to: "done", label: "Done" }];
  if (status === "in_progress") return [{ to: "done", label: "Done" }, { to: "todo", label: "Back to To do" }];
  return [{ to: "in_progress", label: "Reopen" }];
}
