// Planned-load limit (default 80%): a person's planned task hours in a work week may not exceed
// that share of their capacity, so the rest stays free for ad hoc work. Pure; the Server Actions
// call it before any change that would add load (FR-ITEM-01/02, FR-AVL-02).
//
// The week checked is the work week of the item's due date; an item with no due date, or one
// already overdue, counts in the current week (same rule as the availability load).

import { format, parseISO } from "date-fns";
import {
  countsInPeriod,
  effectiveRemaining,
  periodCapacity,
  roundHours,
  roundPct,
  type AvailabilityInput,
} from "./availability";
import type { IsoDate } from "./dates";
import type { ItemStatus } from "./stages";
import { workWeekOf } from "./working-days";

/** The load-relevant fields of one item. */
export type ItemLoadState = {
  /** Phase 1–7. */
  stage: number;
  /** Status in the phase; a done task adds no load. Missing = open. */
  status?: ItemStatus;
  remainingH: number | null;
  estimateH: number | null;
  defaultEstimateH: number;
  dueDate: IsoDate | null;
};

export type PlannedChange = {
  /** The item being changed; null for a new item. Its current row in `input.items` is ignored. */
  itemId: string | null;
  /** The item as it counts for THIS assignee now; null if it is new or belongs to someone else. */
  before: ItemLoadState | null;
  /** The item as it would be after the change. */
  after: ItemLoadState;
};

export type PlannedLimitResult = {
  ok: boolean;
  plannedPct: number;
  limitPct: number;
  plannedH: number;
  capacityH: number;
  week: { from: IsoDate; to: IsoDate };
  message: string;
};

const EPSILON = 1e-9;

/** The work week an item's hours count in. */
export function loadWeekFor(dueDate: IsoDate | null, today: IsoDate): { from: IsoDate; to: IsoDate } {
  return workWeekOf(dueDate === null || dueDate < today ? today : dueDate);
}

export function weekLabel(week: { from: IsoDate; to: IsoDate }): string {
  const from = parseISO(week.from);
  const to = parseISO(week.to);
  return from.getMonth() === to.getMonth()
    ? `${format(from, "d")}–${format(to, "d MMM")}`
    : `${format(from, "d MMM")} – ${format(to, "d MMM")}`;
}

function hoursOf(state: ItemLoadState): number {
  return effectiveRemaining(state).hours;
}

export function checkPlannedLimit(args: {
  input: AvailabilityInput;
  today: IsoDate;
  capPct: number;
  personName: string;
  change: PlannedChange;
}): PlannedLimitResult {
  const { input, today, capPct, personName, change } = args;
  const week = loadWeekFor(change.after.dueDate, today);
  const capacityH = periodCapacity(input, week);

  // Everything else this person has planned in that week.
  const others = input.items
    .filter((item) => change.itemId === null || item.id !== change.itemId)
    .filter((item) => countsInPeriod(item, week, today))
    .reduce((sum, item) => sum + effectiveRemaining(item).hours, 0);

  const afterH = countsInPeriod(change.after, week, today) ? hoursOf(change.after) : 0;
  const beforeH = change.before && countsInPeriod(change.before, week, today) ? hoursOf(change.before) : 0;

  const plannedH = others + afterH;
  const plannedPct = capacityH > 0 ? (plannedH / capacityH) * 100 : plannedH > 0 ? Infinity : 0;
  const limitPct = capPct;

  // Never block a change that does not add load in that week (lower hours, Backlog/Done, …).
  const adds = afterH > beforeH + EPSILON;
  const ok = !adds || plannedPct <= limitPct + EPSILON;

  const pctText = Number.isFinite(plannedPct) ? `${roundPct(plannedPct)}%` : "over 100%";
  const message = ok
    ? `${personName} is at ${pctText} planned for ${weekLabel(week)}.`
    : capacityH <= 0
      ? `${personName} has no capacity for ${weekLabel(week)} (leave or holidays), so no work can be planned that week.`
      : `${personName} would be at ${pctText} planned (${roundHours(plannedH)} of ${roundHours(capacityH)} h) for ${weekLabel(week)}; ` +
        `the limit is ${roundPct(limitPct)}% so ${roundPct(100 - limitPct)}% stays free for ad hoc work.`;

  return { ok, plannedPct, limitPct, plannedH, capacityH, week, message };
}

/**
 * Hours left after the estimate changes. Hours left drives planned load, so it moves by the same
 * amount as the estimate (never below 0) and keeps any progress already logged. Empty hours left
 * stays empty (the estimate is used directly); clearing the estimate leaves hours left alone.
 */
export function remainingAfterEstimateChange(
  oldEstimate: number | null,
  newEstimate: number | null,
  remaining: number | null,
): number | null {
  if (remaining === null || newEstimate === null) return remaining;
  if (oldEstimate === null) return remaining === 0 ? newEstimate : remaining;
  return Math.max(0, Math.round((remaining + (newEstimate - oldEstimate)) * 100) / 100);
}

/** Where a task's hours count after a due-date change: "this week" or e.g. "the week of 7–11 Dec". */
export function loadWeekNote(dueDate: IsoDate | null, today: IsoDate): string {
  const week = loadWeekFor(dueDate, today);
  const current = loadWeekFor(null, today);
  return week.from === current.from ? "this week" : `the week of ${weekLabel(week)}`;
}
