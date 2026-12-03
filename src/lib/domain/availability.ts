// Availability maths (PHASE1_PLAN.md section 5, spec §8.1, decision D4). Pure functions only.
//
//   capacity          = Σ_d [H·(1−leave_d)·(1−holiday_d) − NP_d]   (working days; no allocation %)
//   load              = Σ effectiveRemaining(item) for unfinished items in phases 2–7 due in the
//                       period; items with no due date and overdue open items count in the
//                       current week.
//   utilisation       = load / capacity;  free = capacity − load
//   byProject         = each project's planned hours and share of the week's capacity
//   (Allocation % was removed on 1 Dec 2026: planned load comes from task hours. The planned
//    limit – default 80% – is checked by planned-limit.ts.)
//   bands             = Free < 80 ≤ Optimal ≤ 100 < Stretched ≤ 110 < Over

import { addDaysIso, type IsoDate } from "./dates";
import { countsInLoad, type ItemStatus } from "./stages";
import { isWorkingDay, weekdayOf, workingDaysIn } from "./working-days";

/** Leave on a day: 0 = working, 0.5 = half day, 1 = full day. */
export type LeavePortion = 0 | 0.5 | 1;

export type CapacityDay = {
  hoursPerDay: number;
  leavePortion: LeavePortion;
  isHoliday: boolean;
  nonProjectHours: number;
};

/** Hours a person can give to project work on one working day: H·(1−leave)·(1−holiday) − NP, never below 0. */
export function dayCapacity(day: CapacityDay): number {
  const available = day.hoursPerDay * (1 - day.leavePortion) * (day.isHoliday ? 0 : 1);
  return Math.max(0, available - day.nonProjectHours);
}

/** Sum of dayCapacity over working days (callers pass Mon–Fri only). */
export function capacityForDays(days: readonly CapacityDay[]): number {
  return days.reduce((total, day) => total + dayCapacity(day), 0);
}

export function leaveLabel(portion: number): string {
  return portion === 0.5 ? "Half day" : "Full day";
}

// ---------------------------------------------------------------------------
// Inputs (shape of the availability_inputs RPC, already parsed)
// ---------------------------------------------------------------------------
export type AvailabilityItem = {
  id: string | null;
  projectId: string | null;
  label: string;
  /** Phase 1–7. */
  stage: number;
  /** Status in the phase; missing = open. */
  status?: ItemStatus;
  /**
   * Completed tasks only: the business date the work counts on (workDateOf). Done work uses its
   * estimate (or the project default) as time spent on that day, in any phase.
   */
  workDate?: IsoDate | null;
  remainingH: number | null;
  estimateH: number | null;
  defaultEstimateH: number;
  dueDate: IsoDate | null;
  pickedToday: boolean;
};

export type AvailabilityInput = {
  hoursPerDay: number;
  leave: { date: IsoDate; portion: number }[];
  /** Either a specific date or a recurring weekday (1 = Monday … 5 = Friday). */
  nonProject: { date: IsoDate | null; weekday: number | null; hours: number }[];
  holidays: IsoDate[];
  items: AvailabilityItem[];
  hasUpdateToday: boolean;
};

export type Band = "free" | "optimal" | "stretched" | "over";

export const BAND_LABEL: Record<Band, string> = {
  free: "Free",
  optimal: "Optimal",
  stretched: "Stretched",
  over: "Over",
};

/** Bands use the unrounded percentage. */
export function band(utilisationPct: number): Band {
  if (utilisationPct < 80) return "free";
  if (utilisationPct <= 100) return "optimal";
  if (utilisationPct <= 110) return "stretched";
  return "over";
}

/** Display rounding: half up, whole percent. */
export function roundPct(value: number): number {
  return Math.floor(value + 0.5 + 1e-9);
}

/** Hours rounding for display: one decimal, half up. */
export function roundHours(value: number): number {
  return Math.floor(value * 10 + 0.5 + 1e-9) / 10;
}

/** remaining → estimate → project default; flags estimate_missing when both are empty. */
export function effectiveRemaining(item: Pick<AvailabilityItem, "remainingH" | "estimateH" | "defaultEstimateH">): {
  hours: number;
  estimateMissing: boolean;
} {
  if (item.remainingH !== null) return { hours: item.remainingH, estimateMissing: false };
  if (item.estimateH !== null) return { hours: item.estimateH, estimateMissing: false };
  return { hours: item.defaultEstimateH, estimateMissing: true };
}

/** Projects are grouped by id when visible, otherwise by their masked label. */
export function projectKey(x: { projectId: string | null; label: string }): string {
  return x.projectId ?? `masked:${x.label}`;
}

function capacityDayFor(input: AvailabilityInput, day: IsoDate): CapacityDay {
  const leave = input.leave.find((l) => l.date === day)?.portion ?? 0;
  const weekday = weekdayOf(day);
  const np = input.nonProject
    .filter((n) => n.date === day || (n.date === null && n.weekday === weekday))
    .reduce((sum, n) => sum + n.hours, 0);
  return {
    hoursPerDay: input.hoursPerDay,
    leavePortion: (leave >= 1 ? 1 : leave >= 0.5 ? 0.5 : 0) as LeavePortion,
    isHoliday: input.holidays.includes(day),
    nonProjectHours: np,
  };
}

export type ProjectAvailability = {
  key: string;
  projectId: string | null;
  label: string;
  /** Planned hours on this project in the period. */
  load: number;
  /** load ÷ the person's total capacity × 100 (Infinity when there is no capacity). */
  sharePct: number;
};

export type Availability = {
  capacity: number;
  load: number;
  free: number;
  utilisationPct: number;
  band: Band;
  estimateMissingCount: number;
  byProject: ProjectAvailability[];
  /** Part of `load` that is completed work (done tasks on their work date). */
  doneLoad: number;
};

/**
 * The day a completed task's hours count on: its due date when that is on or before the day it
 * was completed (work recorded afterwards, e.g. "did this on Monday"), otherwise the completion
 * day. Mirrors private.work_date (migration 0035).
 */
export function workDateOf(dueDate: IsoDate | null, completedOn: IsoDate): IsoDate {
  return dueDate !== null && dueDate < completedOn ? dueDate : completedOn;
}

function summarise(capacity: number, load: number): { utilisationPct: number; band: Band } {
  const utilisationPct = capacity > 0 ? (load / capacity) * 100 : load > 0 ? Infinity : 0;
  return { utilisationPct, band: band(utilisationPct) };
}

/**
 * Whether an item counts in the load of `period` (§8.1 rules). Completed work counts on its work
 * date (any phase); open work in phases 2–7 counts in its due week, or – undated or overdue – in
 * the current week.
 */
export function countsInPeriod(
  item: Pick<AvailabilityItem, "stage" | "status" | "dueDate" | "workDate">,
  period: { from: IsoDate; to: IsoDate },
  today: IsoDate,
): boolean {
  if (item.status === "done") {
    return item.workDate != null && item.workDate >= period.from && item.workDate <= period.to;
  }
  if (!countsInLoad(item.stage, item.status)) return false;
  const dueInPeriod = item.dueDate !== null && item.dueDate >= period.from && item.dueDate <= period.to;
  const periodIncludesToday = period.from <= today && today <= period.to;
  const carriedIntoThisWeek = periodIncludesToday && (item.dueDate === null || item.dueDate < today);
  return dueInPeriod || carriedIntoThisWeek;
}

/** Capacity (hours) over the working days of a period: leave, holidays and non-project time removed. */
export function periodCapacity(input: AvailabilityInput, period: { from: IsoDate; to: IsoDate }): number {
  // Weekdays only; a holiday is visited too and contributes 0 through capacityDayFor.
  return workingDaysIn(period.from, period.to).reduce((sum, day) => sum + dayCapacity(capacityDayFor(input, day)), 0);
}

function build(capacity: number, items: readonly AvailabilityItem[]): Availability {
  const loadByKey = new Map<string, { projectId: string | null; label: string; load: number }>();
  let estimateMissingCount = 0;
  let doneLoad = 0;
  for (const item of items) {
    const { hours, estimateMissing } = effectiveRemaining(item);
    if (estimateMissing) estimateMissingCount += 1;
    if (item.status === "done") doneLoad += hours;
    const key = projectKey(item);
    const entry = loadByKey.get(key) ?? { projectId: item.projectId, label: item.label, load: 0 };
    entry.load += hours;
    loadByKey.set(key, entry);
  }
  const byProject: ProjectAvailability[] = [...loadByKey.entries()]
    .map(([key, p]) => ({
      key,
      projectId: p.projectId,
      label: p.label,
      load: p.load,
      sharePct: capacity > 0 ? (p.load / capacity) * 100 : p.load > 0 ? Infinity : 0,
    }))
    .filter((p) => p.load > 0)
    .sort((a, b) => b.load - a.load || a.label.localeCompare(b.label));

  const load = byProject.reduce((sum, p) => sum + p.load, 0);
  return { capacity, load, free: capacity - load, ...summarise(capacity, load), estimateMissingCount, byProject, doneLoad };
}

/**
 * Week (or any period) view, §8.1. `today` decides which items count "in the current week"
 * (no due date, or overdue and still open).
 */
export function periodAvailability(
  input: AvailabilityInput,
  period: { from: IsoDate; to: IsoDate },
  today: IsoDate,
): Availability {
  return build(
    periodCapacity(input, period),
    input.items.filter((item) => countsInPeriod(item, period, today)),
  );
}

/**
 * Today view (D4): today's capacity minus the remaining hours of the items picked as "Today"
 * (with no update yet: open items due today or overdue), plus work completed today.
 */
export function todayAvailability(input: AvailabilityInput, today: IsoDate): Availability {
  const capacity = isWorkingDay(today, new Set(input.holidays)) ? dayCapacity(capacityDayFor(input, today)) : 0;
  const counted = input.items.filter((item) =>
    item.status === "done"
      ? item.workDate === today
      : input.hasUpdateToday
        ? item.pickedToday
        : item.dueDate !== null && item.dueDate <= today,
  );
  return build(capacity, counted);
}

/** Parses one row of the availability_inputs RPC. Unknown shapes become empty lists. */
export function parseAvailabilityInput(data: unknown): AvailabilityInput {
  const d = (data ?? {}) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  const num = (v: unknown, fallback = 0) => (v === null || v === undefined ? fallback : Number(v));
  const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const str = (v: unknown) => (typeof v === "string" ? v : null);

  return {
    hoursPerDay: num(d.hours_per_day, 9),
    leave: list(d.leave).map((l) => ({ date: String(l.date), portion: num(l.portion) })),
    nonProject: list(d.non_project).map((n) => ({
      date: str(n.date),
      weekday: numOrNull(n.weekday),
      hours: num(n.hours),
    })),
    holidays: list(d.holidays).map((h) => String(h)),
    items: list(d.items).map((i) => ({
      id: str(i.id),
      projectId: str(i.project_id),
      label: String(i.label ?? ""),
      stage: num(i.stage),
      status: i.status === "todo" || i.status === "in_progress" || i.status === "done" ? i.status : undefined,
      // Done work counts its estimate (remaining is 0 once completed).
      remainingH: i.status === "done" ? null : numOrNull(i.remaining_h),
      workDate: str(i.work_date),
      estimateH: numOrNull(i.estimate_h),
      defaultEstimateH: num(i.default_estimate_h, 4),
      dueDate: str(i.due_date),
      pickedToday: i.picked_today === true,
    })),
    hasUpdateToday: d.has_update_today === true,
  };
}

/** Next working day after `date` (used for "free from" hints). */
export function nextWorkingDay(date: IsoDate, holidays: ReadonlySet<IsoDate> = new Set()): IsoDate {
  let day = addDaysIso(date, 1);
  while (!isWorkingDay(day, holidays)) day = addDaysIso(day, 1);
  return day;
}
