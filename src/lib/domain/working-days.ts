import { addDaysIso, type IsoDate } from "./dates";

// Working days = Mon–Fri minus holidays (CLAUDE.md). Holidays are injected (FR-TEAM-04 loads them).

/** 0 = Sunday … 6 = Saturday, for a calendar date. */
export function weekdayOf(date: IsoDate): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function isWorkingDay(date: IsoDate, holidays: ReadonlySet<IsoDate> = new Set()): boolean {
  const day = weekdayOf(date);
  return day !== 0 && day !== 6 && !holidays.has(date);
}

/**
 * Working days elapsed from `from` to `to`: counts working days in (from, to].
 * Raised Friday, checked Monday = 1. Same day = 0. Negative ranges give 0.
 */
export function workingDaysBetween(
  from: IsoDate,
  to: IsoDate,
  holidays: ReadonlySet<IsoDate> = new Set(),
): number {
  if (to <= from) return 0;
  let count = 0;
  for (let day = addDaysIso(from, 1); day <= to; day = addDaysIso(day, 1)) {
    if (isWorkingDay(day, holidays)) count += 1;
  }
  return count;
}

/** The working days in [from, to] inclusive. */
export function workingDaysIn(
  from: IsoDate,
  to: IsoDate,
  holidays: ReadonlySet<IsoDate> = new Set(),
): IsoDate[] {
  const days: IsoDate[] = [];
  for (let day = from; day <= to; day = addDaysIso(day, 1)) {
    if (isWorkingDay(day, holidays)) days.push(day);
  }
  return days;
}

/** Monday–Friday of the week containing `date` (weekends belong to the week just ended). */
export function workWeekOf(date: IsoDate): { from: IsoDate; to: IsoDate } {
  const day = weekdayOf(date);
  const sinceMonday = (day + 6) % 7;
  const monday = addDaysIso(date, -sinceMonday);
  return { from: monday, to: addDaysIso(monday, 4) };
}
