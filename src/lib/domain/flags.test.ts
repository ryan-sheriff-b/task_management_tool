import { describe, expect, it } from "vitest";
import { blockerAgeDays, daysInStage, flagsFor, type FlaggableItem } from "./flags";
import { workWeekOf, workingDaysBetween } from "./working-days";

const TZ = "Asia/Kolkata";

const base: FlaggableItem = {
  stage: 4,
  stageSince: "2026-11-30T05:00:00Z", // Mon 30 Nov, 10:30 IST
  dueDate: null,
  estimateH: 4,
  remainingH: 2,
  isBlocked: false,
};

describe("working days", () => {
  it("blocker raised Friday, checked Monday = 1 working day", () => {
    expect(workingDaysBetween("2026-11-27", "2026-11-30")).toBe(1);
    expect(blockerAgeDays("2026-11-27T06:00:00Z", "2026-11-30", TZ)).toBe(1);
  });

  it("skips holidays", () => {
    expect(workingDaysBetween("2026-12-24", "2026-12-28", new Set(["2026-12-25"]))).toBe(1);
  });

  it("uses the time zone for the raise date", () => {
    // 20:00 UTC Thu = 01:30 IST Fri, so it counts as raised on Friday.
    expect(blockerAgeDays("2026-11-26T20:00:00Z", "2026-11-30", TZ)).toBe(1);
    expect(blockerAgeDays("2026-11-26T20:00:00Z", "2026-11-30", "Europe/London")).toBe(2);
  });

  it("finds Monday–Friday of the week, with weekends in the week just ended", () => {
    expect(workWeekOf("2026-12-02")).toEqual({ from: "2026-11-30", to: "2026-12-04" });
    expect(workWeekOf("2026-12-06")).toEqual({ from: "2026-11-30", to: "2026-12-04" });
  });
});

describe("flagsFor", () => {
  const project = { staleDays: 3 };

  it("is stale only after more than stale_days working days in the stage", () => {
    expect(daysInStage(base.stageSince, "2026-12-03", TZ)).toBe(3);
    expect(flagsFor(base, project, "2026-12-03", TZ)).not.toContain("stale");
    expect(flagsFor(base, project, "2026-12-04", TZ)).toContain("stale");
  });

  it("does not count the weekend toward staleness", () => {
    const friday = { ...base, stageSince: "2026-11-27T05:00:00Z" };
    expect(flagsFor(friday, project, "2026-12-02", TZ)).not.toContain("stale");
  });

  it("flags overdue, no estimate and blocked", () => {
    const flags = flagsFor(
      { ...base, dueDate: "2026-11-29", estimateH: null, remainingH: null, isBlocked: true },
      project,
      "2026-11-30",
      TZ,
    );
    expect(flags).toEqual(["blocked", "overdue", "no_estimate"]);
  });

  it("never flags a completed task, and never flags Backlog as stale", () => {
    expect(flagsFor({ ...base, status: "done", dueDate: "2026-01-01" }, project, "2026-12-30", TZ)).toEqual([]);
    expect(flagsFor({ ...base, status: "in_progress", dueDate: "2026-01-01" }, project, "2026-12-30", TZ)).toContain("overdue");
    expect(flagsFor({ ...base, stage: 1 }, project, "2026-12-30", TZ)).not.toContain("stale");
  });
});

describe("company holidays (FR-TEAM-04)", () => {
  // Wed 2 Dec 2026 is a holiday in this example.
  const holidays = new Set(["2026-12-02"]);
  const project = { staleDays: 3 };

  it("does not count a holiday toward days in phase or the stale flag", () => {
    // Entered Mon 30 Nov; on Fri 4 Dec that is Tue, Wed, Thu, Fri = 4 days, or 3 without Wednesday.
    expect(daysInStage(base.stageSince, "2026-12-04", TZ)).toBe(4);
    expect(flagsFor(base, project, "2026-12-04", TZ)).toContain("stale");
    expect(daysInStage(base.stageSince, "2026-12-04", TZ, holidays)).toBe(3);
    expect(flagsFor(base, project, "2026-12-04", TZ, holidays)).not.toContain("stale");
  });

  it("does not age a blocker over a holiday", () => {
    // Raised Tue 1 Dec; on the Wednesday holiday no working day has passed, so it is not red yet.
    expect(blockerAgeDays("2026-12-01T06:00:00Z", "2026-12-02", TZ)).toBe(1);
    expect(blockerAgeDays("2026-12-01T06:00:00Z", "2026-12-02", TZ, holidays)).toBe(0);
  });
});

