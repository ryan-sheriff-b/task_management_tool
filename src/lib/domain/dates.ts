import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";

/** A calendar date as `YYYY-MM-DD` (Postgres `date`). */
export type IsoDate = string;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): value is IsoDate {
  if (!ISO_DATE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Today's calendar date in the given IANA time zone. */
export function todayIn(timeZone: string, now: Date = new Date()): IsoDate {
  return format(new TZDate(now, timeZone), "yyyy-MM-dd");
}

/** Adds whole days to an ISO date without any time-zone effects. */
export function addDaysIso(date: IsoDate, days: number): IsoDate {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Latest due date we accept: two years ahead (catches typos such as 2062 for 2026). */
export const MAX_DUE_DAYS_AHEAD = 730;

/**
 * Validates a due date against today (in the user's time zone). Empty is fine (no due date).
 * Returns an error message, or null when the date is allowed.
 */
export function dueDateError(dueDate: IsoDate | null, today: IsoDate): string | null {
  if (dueDate === null) return null;
  if (dueDate < today) return "The due date cannot be in the past.";
  if (dueDate > addDaysIso(today, MAX_DUE_DAYS_AHEAD)) return "Choose a due date within the next 2 years.";
  return null;
}
