// Item flags (FR-BKT-03, FR-SDLC-04): overdue, stale, no estimate, blocked. Only for open tasks
// (status To do / In progress); a completed task has no flags.

import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";
import type { IsoDate } from "./dates";
import { isOpen, type ItemStatus } from "./stages";
import { workingDaysBetween } from "./working-days";

export type ItemFlag = "overdue" | "stale" | "no_estimate" | "blocked";

export const FLAG_LABEL: Record<ItemFlag, string> = {
  overdue: "Overdue",
  stale: "Stale",
  no_estimate: "No estimate",
  blocked: "Blocked",
};

export type FlaggableItem = {
  /** Phase 1–7. */
  stage: number;
  /** Missing = treated as open (older callers). */
  status?: ItemStatus;
  /** ISO timestamp (timestamptz). */
  stageSince: string;
  dueDate: IsoDate | null;
  estimateH: number | null;
  remainingH: number | null;
  isBlocked: boolean;
};

/** The calendar date of a timestamp in a time zone. */
export function dateIn(timestamp: string, timeZone: string): IsoDate {
  return format(new TZDate(new Date(timestamp), timeZone), "yyyy-MM-dd");
}

/** Working days the item has been in its current phase (FR-SDLC-04). */
export function daysInStage(
  stageSince: string,
  today: IsoDate,
  timeZone: string,
  holidays: ReadonlySet<IsoDate> = new Set(),
): number {
  return workingDaysBetween(dateIn(stageSince, timeZone), today, holidays);
}

export function flagsFor(
  item: FlaggableItem,
  project: { staleDays: number },
  today: IsoDate,
  timeZone: string,
  holidays: ReadonlySet<IsoDate> = new Set(),
): ItemFlag[] {
  if (item.status !== undefined && !isOpen(item.status)) return [];
  const flags: ItemFlag[] = [];
  if (item.isBlocked) flags.push("blocked");
  if (item.dueDate !== null && item.dueDate < today) flags.push("overdue");
  // Backlog items wait by design; staleness = too long in a planned phase while not done.
  if (item.stage > 1 && daysInStage(item.stageSince, today, timeZone, holidays) > project.staleDays) {
    flags.push("stale");
  }
  if (item.estimateH === null && item.remainingH === null) flags.push("no_estimate");
  return flags;
}

/** Blocker age in working days (FR-BLK-02). Raised Friday, checked Monday = 1. */
export function blockerAgeDays(
  raisedAt: string,
  today: IsoDate,
  timeZone: string,
  holidays: ReadonlySet<IsoDate> = new Set(),
): number {
  return workingDaysBetween(dateIn(raisedAt, timeZone), today, holidays);
}
