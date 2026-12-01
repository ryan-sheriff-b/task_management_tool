// Time in each phase (FR-HIST-03). Pure: the caller passes the item's phase history.
// Phases are 1–7. Old history may contain the retired stage 8 "Done": such an entry is the moment
// the task was completed, so it ends the previous segment and has no segment of its own.

import type { IsoDate } from "./dates";
import { dateIn } from "./flags";
import { workingDaysBetween } from "./working-days";

/** The item entered `stage` at `at` (ISO timestamp). Pass in chronological order: created, then each change. */
export type StageEntry = { stage: number; at: string };

/** A blocker's open interval (ISO timestamps); `resolvedAt` null = still open. */
export type BlockedInterval = { raisedAt: string; resolvedAt: string | null };

export type StageSegment = {
  stage: number;
  /** Working days spent in this stage (entry date → leaving date, or today for the current stage). */
  workingDays: number;
  /** The stage the item is in now. */
  current: boolean;
  /** Working days within this segment during which a blocker was open. */
  blockedDays: number;
};

function minDate(a: IsoDate, b: IsoDate): IsoDate {
  return a < b ? a : b;
}

function maxDate(a: IsoDate, b: IsoDate): IsoDate {
  return a > b ? a : b;
}

/**
 * One segment per stage visit, in order. Working days are counted like blocker age:
 * entered Friday, left Monday = 1 working day. Dates are taken in `timeZone`.
 */
export function timeInStages(
  entries: readonly StageEntry[],
  today: IsoDate,
  timeZone: string,
  blocked: readonly BlockedInterval[] = [],
  holidays: ReadonlySet<IsoDate> = new Set(),
  /** When the task was completed (closed_at): the last phase stops counting then. */
  endAt: string | null = null,
): StageSegment[] {
  const sorted = [...entries].sort((a, b) => a.at.localeCompare(b.at));
  const end = endAt ? dateIn(endAt, timeZone) : today;
  const intervals = blocked.map((b) => ({
    from: dateIn(b.raisedAt, timeZone),
    to: b.resolvedAt ? dateIn(b.resolvedAt, timeZone) : today,
  }));

  const segments: StageSegment[] = [];
  sorted.forEach((entry, index) => {
    if (entry.stage < 1 || entry.stage > 7) return; // retired "Done" stage: only a boundary
    const next = sorted[index + 1];
    const from = dateIn(entry.at, timeZone);
    const to = next ? minDate(dateIn(next.at, timeZone), end) : end;
    const workingDays = workingDaysBetween(from, to, holidays);

    // Blocked days: the largest overlap of a single blocker with this segment. Overlapping blockers are
    // not summed, so a day is never counted twice (a lower bound when blockers do not overlap).
    let blockedDays = 0;
    for (const interval of intervals) {
      const start = maxDate(from, interval.from);
      const end = minDate(to, interval.to);
      if (end > start) blockedDays = Math.max(blockedDays, workingDaysBetween(start, end, holidays));
    }

    segments.push({
      stage: entry.stage,
      workingDays,
      // The phase it is in now: the last real phase, unless an old "Done" entry follows it.
      current: !next,
      blockedDays: Math.min(blockedDays, workingDays),
    });
  });
  return segments;
}
