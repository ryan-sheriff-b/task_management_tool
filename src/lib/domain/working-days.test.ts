import { describe, expect, it } from "vitest";
import { minutesUntilTimeToday, standupCountdownLabel } from "./working-days";

describe("standup countdown", () => {
  // 04:05 UTC = 09:35 IST
  const now = new Date("2026-11-30T04:05:00Z");

  it("counts minutes until the standup in the team's time zone", () => {
    expect(minutesUntilTimeToday("10:00", "Asia/Kolkata", now)).toBe(25);
    expect(minutesUntilTimeToday("10:00:00", "Asia/Kolkata", now)).toBe(25);
    expect(minutesUntilTimeToday("09:30", "Asia/Kolkata", now)).toBe(-5);
  });

  it("rejects a malformed time", () => {
    expect(minutesUntilTimeToday("ten", "Asia/Kolkata", now)).toBeNull();
  });

  it("labels before, at and after the standup, and stops after an hour", () => {
    expect(standupCountdownLabel(25)).toBe("in 25 min");
    expect(standupCountdownLabel(65)).toBe("in 1 h 5 min");
    expect(standupCountdownLabel(120)).toBe("in 2 h");
    expect(standupCountdownLabel(0)).toBe("now");
    expect(standupCountdownLabel(-5)).toBe("started 5 min ago");
    expect(standupCountdownLabel(-61)).toBeNull();
    expect(standupCountdownLabel(null)).toBeNull();
  });
});
