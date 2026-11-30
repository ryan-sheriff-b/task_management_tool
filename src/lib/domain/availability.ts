// Availability maths (PHASE1_PLAN.md section 5, spec §8.1, decision D4). Pure functions only.
//
//   capacity(project) = Σ_d [H·(1−leave_d)·(1−holiday_d) − NP_d] · alloc_d(project)
//   load              = Σ effectiveRemaining(item) for items in stages 2–7 that are due in the
//                       period; items with no due date and overdue open items count in the
//                       current week.
//   utilisation       = load / capacity;  free = capacity − load
//   bands             = Free < 80 ≤ Optimal ≤ 100 < Stretched ≤ 110 < Over

import { addDaysIso, type IsoDate } from "./dates";
import { countsInLoad } from "./stages";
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
export type AvailabilityAllocation = {
  /** null when the viewer is not a member of the project (masked, NFR-08). */
  projectId: string | null;
  label: string;
  percent: number;
  fromDate: IsoDate;
  toDate: IsoDate | null;
};

export type AvailabilityItem = {
  id: string | null;
  projectId: string | null;
  label: string;
  stage: number;
  remainingH: number | null;
  estimateH: number | null;
  defaultEstimateH: number;
  dueDate: IsoDate | null;
  pickedToday: boolean;
};

export type AvailabilityInput = {
  hoursPerDay: number;
  allocations: AvailabilityAllocation[];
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

function allocationOn(allocations: readonly AvailabilityAllocation[], day: IsoDate, key: string | null) {
  let total = 0;
  for (const a of allocations) {
    if (a.fromDate <= day && (a.toDate === null || a.toDate >= day) && (key === null || projectKey(a) === key)) {
      total += a.percent / 100;
    }
  }
  return total;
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
  capacity: number;
  load: number;
  utilisationPct: number;
  band: Band;
};

export type Availability = {
  capacity: number;
  load: number;
  free: number;
  utilisationPct: number;
  band: Band;
  estimateMissingCount: number;
  byProject: ProjectAvailability[];
};

function summarise(capacity: number, load: number): { utilisationPct: number; band: Band } {
  const utilisationPct = capacity > 0 ? (load / capacity) * 100 : load > 0 ? Infinity : 0;
  return { utilisationPct, band: band(utilisationPct) };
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
  const periodIncludesToday = period.from <= today && today <= period.to;

  // Capacity per project key.
  const keys = new Map<string, { projectId: string | null; label: string }>();
  for (const a of input.allocations) keys.set(projectKey(a), { projectId: a.projectId, label: a.label });
  for (const i of input.items) if (!keys.has(projectKey(i))) keys.set(projectKey(i), { projectId: i.projectId, label: i.label });

  // Weekdays only; a holiday is visited too and contributes 0 through capacityDayFor.
  const capacityByKey = new Map<string, number>();
  for (const day of workingDaysIn(period.from, period.to)) {
    const dayCap = dayCapacity(capacityDayFor(input, day));
    for (const key of keys.keys()) {
      capacityByKey.set(key, (capacityByKey.get(key) ?? 0) + dayCap * allocationOn(input.allocations, day, key));
    }
  }

  // Load per project key.
  const loadByKey = new Map<string, number>();
  let estimateMissingCount = 0;
  for (const item of input.items) {
    if (!countsInLoad(item.stage)) continue;
    const dueInPeriod = item.dueDate !== null && item.dueDate >= period.from && item.dueDate <= period.to;
    const carriedIntoThisWeek = periodIncludesToday && (item.dueDate === null || item.dueDate < today);
    if (!dueInPeriod && !carriedIntoThisWeek) continue;
    const { hours, estimateMissing } = effectiveRemaining(item);
    if (estimateMissing) estimateMissingCount += 1;
    loadByKey.set(projectKey(item), (loadByKey.get(projectKey(item)) ?? 0) + hours);
  }

  const byProject: ProjectAvailability[] = [...keys.entries()]
    .map(([key, meta]) => {
      const capacity = capacityByKey.get(key) ?? 0;
      const load = loadByKey.get(key) ?? 0;
      return { key, ...meta, capacity, load, ...summarise(capacity, load) };
    })
    .filter((p) => p.capacity > 0 || p.load > 0)
    .sort((a, b) => a.label.localeCompare(b.label));

  const capacity = byProject.reduce((sum, p) => sum + p.capacity, 0);
  const load = byProject.reduce((sum, p) => sum + p.load, 0);
  return { capacity, load, free: capacity - load, ...summarise(capacity, load), estimateMissingCount, byProject };
}

/**
 * Today view (D4): today's capacity minus the remaining hours of the items picked as "Today".
 * With no update yet, falls back to open items due today or overdue.
 */
export function todayAvailability(input: AvailabilityInput, today: IsoDate): Availability {
  const capDay = isWorkingDay(today, new Set(input.holidays)) ? dayCapacity(capacityDayFor(input, today)) : 0;
  const keys = new Map<string, { projectId: string | null; label: string }>();
  for (const a of input.allocations) keys.set(projectKey(a), { projectId: a.projectId, label: a.label });
  for (const i of input.items) if (!keys.has(projectKey(i))) keys.set(projectKey(i), { projectId: i.projectId, label: i.label });

  const counted = input.items.filter((item) =>
    input.hasUpdateToday ? item.pickedToday : item.dueDate !== null && item.dueDate <= today,
  );
  const loadByKey = new Map<string, number>();
  let estimateMissingCount = 0;
  for (const item of counted) {
    const { hours, estimateMissing } = effectiveRemaining(item);
    if (estimateMissing) estimateMissingCount += 1;
    loadByKey.set(projectKey(item), (loadByKey.get(projectKey(item)) ?? 0) + hours);
  }

  const byProject = [...keys.entries()]
    .map(([key, meta]) => {
      const capacity = capDay * allocationOn(input.allocations, today, key);
      const load = loadByKey.get(key) ?? 0;
      return { key, ...meta, capacity, load, ...summarise(capacity, load) };
    })
    .filter((p) => p.capacity > 0 || p.load > 0)
    .sort((a, b) => a.label.localeCompare(b.label));

  const capacity = byProject.reduce((sum, p) => sum + p.capacity, 0);
  const load = byProject.reduce((sum, p) => sum + p.load, 0);
  return { capacity, load, free: capacity - load, ...summarise(capacity, load), estimateMissingCount, byProject };
}

/** Parses one row of the availability_inputs RPC. Unknown shapes become empty lists. */
export function parseAvailabilityInput(data: unknown): AvailabilityInput {
  const d = (data ?? {}) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  const num = (v: unknown, fallback = 0) => (v === null || v === undefined ? fallback : Number(v));
  const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const str = (v: unknown) => (typeof v === "string" ? v : null);

  return {
    hoursPerDay: num(d.hours_per_day, 8),
    allocations: list(d.allocations).map((a) => ({
      projectId: str(a.project_id),
      label: String(a.label ?? ""),
      percent: num(a.percent),
      fromDate: String(a.from_date),
      toDate: str(a.to_date),
    })),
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
      remainingH: numOrNull(i.remaining_h),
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
