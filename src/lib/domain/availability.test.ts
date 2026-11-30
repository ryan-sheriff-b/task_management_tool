import { describe, expect, it } from "vitest";
import { capacityForDays, dayCapacity, type CapacityDay } from "./availability";

const workingDay: CapacityDay = { hoursPerDay: 8, leavePortion: 0, isHoliday: false, nonProjectHours: 0 };

describe("dayCapacity", () => {
  it("is the full day with no leave", () => {
    expect(dayCapacity(workingDay)).toBe(8);
  });

  it("is halved by half-day leave (block 2 check)", () => {
    expect(dayCapacity({ ...workingDay, leavePortion: 0.5 })).toBe(4);
  });

  it("is zero on full-day leave or a holiday", () => {
    expect(dayCapacity({ ...workingDay, leavePortion: 1 })).toBe(0);
    expect(dayCapacity({ ...workingDay, isHoliday: true })).toBe(0);
  });

  it("subtracts non-project time and never goes below zero", () => {
    expect(dayCapacity({ ...workingDay, nonProjectHours: 2 })).toBe(6);
    expect(dayCapacity({ ...workingDay, leavePortion: 1, nonProjectHours: 2 })).toBe(0);
  });
});

describe("capacityForDays", () => {
  const week = (overrides: Partial<CapacityDay>[]) => overrides.map((o) => ({ ...workingDay, ...o }));

  it("8.2 example: 5 days at 8 h with 1 leave day gives 32 h", () => {
    expect(capacityForDays(week([{}, {}, { leavePortion: 1 }, {}, {}]))).toBe(32);
  });

  it("8.2 example plus 2 h non-project time gives 30 h", () => {
    expect(capacityForDays(week([{ nonProjectHours: 2 }, {}, { leavePortion: 1 }, {}, {}]))).toBe(30);
  });
});
