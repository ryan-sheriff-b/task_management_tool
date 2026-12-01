import { addDaysIso, type IsoDate } from "./dates";

/** One allocation row: `toDate` null means open-ended. Both dates are inclusive. */
export type AllocationInterval = {
  percent: number;
  fromDate: IsoDate;
  toDate: IsoDate | null;
};

/** A run of consecutive days on which the total allocation exceeds the limit (default 100%). */
export type OverAllocation = {
  fromDate: IsoDate;
  /** Inclusive; null when the over-allocation has no end date. */
  toDate: IsoDate | null;
  totalPercent: number;
};

export const MAX_ALLOCATION_PERCENT = 100;

/**
 * Periods where one person's allocations add up to more than 100% (FR-TEAM-02).
 * Pass the intervals of a single person, across every project.
 */
export function findOverAllocations(
  intervals: readonly AllocationInterval[],
  limit: number = MAX_ALLOCATION_PERCENT,
): OverAllocation[] {
  // Each interval contributes from fromDate up to (but excluding) the day after toDate.
  const boundaries = new Set<IsoDate>();
  for (const interval of intervals) {
    boundaries.add(interval.fromDate);
    if (interval.toDate !== null) boundaries.add(addDaysIso(interval.toDate, 1));
  }
  const points = [...boundaries].sort();

  const result: OverAllocation[] = [];
  for (let i = 0; i < points.length; i += 1) {
    const start = points[i];
    const nextStart = points[i + 1] ?? null;
    const total = sumPercentOn(intervals, start);
    if (total <= limit) continue;

    const end = nextStart === null ? null : addDaysIso(nextStart, -1);
    const previous = result.at(-1);
    if (
      previous &&
      previous.totalPercent === total &&
      previous.toDate !== null &&
      addDaysIso(previous.toDate, 1) === start
    ) {
      previous.toDate = end;
    } else {
      result.push({ fromDate: start, toDate: end, totalPercent: total });
    }
  }
  return result;
}

function sumPercentOn(intervals: readonly AllocationInterval[], day: IsoDate): number {
  let total = 0;
  for (const interval of intervals) {
    if (interval.fromDate <= day && (interval.toDate === null || interval.toDate >= day)) {
      total += interval.percent;
    }
  }
  // Percentages have at most 2 decimals; round to avoid float noise such as 100.00000001.
  return Math.round(total * 100) / 100;
}
