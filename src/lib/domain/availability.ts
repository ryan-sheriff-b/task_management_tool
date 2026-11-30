// Capacity maths from PHASE1_PLAN.md section 5 (spec §8.1).
// Block 2 needs per-day capacity (leave halves a day). Load, bands and per-project
// capacity arrive with the rest of this module in block 4.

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
