// Read-only weekly timesheet (FR-AVL-01): what a person's week was spent on, Monday to Sunday.
// Built from data StandupHub already has – no hours are typed in:
//   * completed tasks: their estimate (or the project default) on their work date (migration 0035);
//   * non-project time: dated entries, and weekly entries on each matching weekday (not holidays);
//   * leave: hours per day × portion.
import { addDaysIso, type IsoDate } from "./dates";
import { weekdayOf } from "./working-days";

export type TimesheetKind = "task" | "non_project" | "leave";

export type TimesheetEntry = {
  kind: TimesheetKind;
  /** Column 1, e.g. "PAY · Payments revamp", "Non-project activity", or a masked client code. */
  projectLabel: string;
  /** Column 2, e.g. "PAY-12 Checkout retries" or a non-project title. */
  work: string;
  /** Extra detail under the work text (category, "every Monday"…). */
  detail?: string;
  /** Opens the task (`?item=`) when the viewer may see it. */
  itemId?: string | null;
  /** Task key shown before the work text, e.g. "PAY-12". */
  itemKey?: string;
  date: IsoDate;
  hours: number;
};

export type TimesheetRow = {
  key: string;
  kind: TimesheetKind;
  projectLabel: string;
  work: string;
  detail?: string;
  itemId?: string | null;
  itemKey?: string;
  /** Hours per day, Monday … Sunday. */
  hours: number[];
  total: number;
};

export type Timesheet = {
  days: IsoDate[];
  rows: TimesheetRow[];
  dayTotals: number[];
  total: number;
};

const KIND_ORDER: Record<TimesheetKind, number> = { non_project: 0, leave: 1, task: 2 };

/** Monday … Sunday of the week starting on `monday`. */
export function weekDays(monday: IsoDate): IsoDate[] {
  return Array.from({ length: 7 }, (_, i) => addDaysIso(monday, i));
}

/** Groups entries into rows (same kind + project + work) with hours per day and totals. */
export function buildTimesheet(entries: readonly TimesheetEntry[], monday: IsoDate): Timesheet {
  const days = weekDays(monday);
  const index = new Map(days.map((d, i) => [d, i]));
  const rows = new Map<string, TimesheetRow>();
  for (const e of entries) {
    const i = index.get(e.date);
    if (i === undefined || !(e.hours > 0)) continue;
    const key = `${e.kind}|${e.itemId ?? ""}|${e.projectLabel}|${e.work}|${e.detail ?? ""}`;
    const row =
      rows.get(key) ??
      {
        key,
        kind: e.kind,
        projectLabel: e.projectLabel,
        work: e.work,
        detail: e.detail,
        itemId: e.itemId,
        itemKey: e.itemKey,
        hours: Array(7).fill(0),
        total: 0,
      };
    row.hours[i] += e.hours;
    row.total += e.hours;
    rows.set(key, row);
  }
  const sorted = [...rows.values()].sort(
    (a, b) =>
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      a.projectLabel.localeCompare(b.projectLabel) ||
      a.work.localeCompare(b.work, undefined, { numeric: true }),
  );
  const dayTotals = days.map((_, i) => sorted.reduce((sum, r) => sum + r.hours[i], 0));
  return { days, rows: sorted, dayTotals, total: dayTotals.reduce((a, b) => a + b, 0) };
}

/** Non-project time for the week: dated entries as they are, weekly ones on each matching weekday. */
export function nonProjectEntries(
  items: readonly { title: string; category: string; date: IsoDate | null; weekday: number | null; hours: number }[],
  monday: IsoDate,
  holidays: ReadonlySet<IsoDate>,
  categoryLabel: (category: string) => string,
): TimesheetEntry[] {
  const days = weekDays(monday);
  const out: TimesheetEntry[] = [];
  for (const n of items) {
    const base = { kind: "non_project" as const, projectLabel: "Non-project activity", work: n.title };
    if (n.date) {
      out.push({ ...base, detail: categoryLabel(n.category), date: n.date, hours: n.hours });
    } else if (n.weekday) {
      for (const d of days) {
        if (weekdayOf(d) === n.weekday && !holidays.has(d)) {
          out.push({ ...base, detail: `${categoryLabel(n.category)} · weekly`, date: d, hours: n.hours });
        }
      }
    }
  }
  return out;
}

/** Leave as timesheet entries: hours per day × portion (full day = 1, half day = 0.5). */
export function leaveEntries(leave: readonly { date: IsoDate; portion: number }[], hoursPerDay: number): TimesheetEntry[] {
  return leave.map((l) => ({
    kind: "leave" as const,
    projectLabel: "Leave",
    work: l.portion >= 1 ? "Full day" : "Half day",
    date: l.date,
    hours: hoursPerDay * Math.min(1, l.portion),
  }));
}

/** "4h 00m", "30m", "–" (for 0), like common timesheet tools. */
export function formatDuration(hours: number): string {
  if (!(hours > 0)) return "–";
  const minutes = Math.round(hours * 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}
