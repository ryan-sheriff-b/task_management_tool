// The 8 SDLC stages (FR-SDLC-01..05). Mirrors the `stages` table seeded in migration 0001.

export type StageId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const STAGES: ReadonlyArray<{ id: StageId; name: string; countsInLoad: boolean }> = [
  { id: 1, name: "Backlog", countsInLoad: false },
  { id: 2, name: "Requirements", countsInLoad: true },
  { id: 3, name: "Design", countsInLoad: true },
  { id: 4, name: "Development", countsInLoad: true },
  { id: 5, name: "Code review", countsInLoad: true },
  { id: 6, name: "QA / Testing", countsInLoad: true },
  { id: 7, name: "UAT", countsInLoad: true },
  { id: 8, name: "Done", countsInLoad: false },
];

export const DONE_STAGE: StageId = 8;

export function isStageId(value: number): value is StageId {
  return Number.isInteger(value) && value >= 1 && value <= 8;
}

export function stageName(stage: number): string {
  return STAGES.find((s) => s.id === stage)?.name ?? `Stage ${stage}`;
}

/** Stages 2–7 count toward load (§8.1). Backlog and Done do not. */
export function countsInLoad(stage: number): boolean {
  return stage >= 2 && stage <= 7;
}

export function nextStage(stage: number): StageId | null {
  return stage < 8 && isStageId(stage + 1) ? ((stage + 1) as StageId) : null;
}

export function previousStage(stage: number): StageId | null {
  return stage > 1 && isStageId(stage - 1) ? ((stage - 1) as StageId) : null;
}
