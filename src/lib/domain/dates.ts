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

/**
 * The company's business time zone (everyone works in India). "Today", work weeks, days in phase,
 * blocker age and standup dates are all counted in this zone, in the app and in the database
 * (private.company_today(), migration 0026), so every screen agrees on the date. A person's own
 * profile time zone is secondary: it is only used to show clock times.
 */
export const COMPANY_TIME_ZONE = "Asia/Kolkata";

/**
 * Public holidays are company-wide: everyone is in India, so holidays are stored with this
 * location (holidays.location) and every profile defaults to it (migration 0028).
 */
export const COMPANY_HOLIDAY_LOCATION = "IN";

/** Today's business date (COMPANY_TIME_ZONE). */
export function companyToday(now: Date = new Date()): IsoDate {
  return todayIn(COMPANY_TIME_ZONE, now);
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

/** Due dates may be up to two years either side of today (catches typos such as 2062 or 2016). */
export const MAX_DUE_DAYS_AHEAD = 730;
export const MAX_DUE_DAYS_BEHIND = 730;

/** Earliest and latest due date accepted on `today` (for the date picker). */
export function dueDateRange(today: IsoDate): { min: IsoDate; max: IsoDate } {
  return { min: addDaysIso(today, -MAX_DUE_DAYS_BEHIND), max: addDaysIso(today, MAX_DUE_DAYS_AHEAD) };
}

/**
 * Validates a due date against today (company business date). Empty is fine (no due date). Past
 * dates are allowed so finished or overdue work can be recorded (it then shows as overdue while
 * open). Returns an error message, or null when the date is allowed.
 */
export function dueDateError(dueDate: IsoDate | null, today: IsoDate): string | null {
  if (dueDate === null) return null;
  const { min, max } = dueDateRange(today);
  if (dueDate < min) return "Choose a due date within the last 2 years.";
  if (dueDate > max) return "Choose a due date within the next 2 years.";
  return null;
}

/**
 * Adds whole years like Postgres `date + interval 'n year'`: 29 Feb becomes 28 Feb in a
 * non-leap year (the day is clamped to the month's length).
 */
export function addYearsIso(date: IsoDate, years: number): IsoDate {
  const [y, m, d] = date.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y + years, m, 0)).getUTCDate();
  return new Date(Date.UTC(y + years, m - 1, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

/**
 * Validates a leave date against the person's today (FR-TEAM-03). Same rules as the database
 * guard (migration 0025): not in the past, Monday to Friday only, at most one year ahead.
 * Returns an error message, or null when the date is allowed.
 */
export function leaveDateError(date: IsoDate, today: IsoDate): string | null {
  if (date < today) return "Leave cannot be in the past.";
  const [y, m, d] = date.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday, 6 = Saturday
  if (weekday === 0 || weekday === 6) return "Leave can only be taken on working days (Monday to Friday).";
  if (date > addYearsIso(today, 1)) return "Leave can be planned up to one year ahead.";
  return null;
}
