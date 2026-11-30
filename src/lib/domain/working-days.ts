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

/**
 * Minutes from `now` until today's `HH:MM` in `timeZone` (negative once it has passed).
 * Used for "Standup at 10:00 (in 25 min)" on My Day.
 */
export function minutesUntilTimeToday(hhmm: string, timeZone: string, now: Date = new Date()): number | null {
  const match = /^(\d{2}):(\d{2})/.exec(hhmm);
  if (!match) return null;
  const target = Number(match[1]) * 60 + Number(match[2]);
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(now)
    .reduce<Record<string, string>>((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  const current = Number(parts.hour) * 60 + Number(parts.minute);
  return target - current;
}

/** "in 25 min", "in 1 h 5 min", "now", "started 5 min ago"; null once it is over an hour past. */
export function standupCountdownLabel(minutes: number | null): string | null {
  if (minutes === null) return null;
  if (minutes > 0) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return h > 0 ? `in ${h} h${m ? ` ${m} min` : ""}` : `in ${m} min`;
  }
  if (minutes === 0) return "now";
  if (minutes >= -60) return `started ${-minutes} min ago`;
  return null;
}
