import { describe, expect, it } from "vitest";
import { buildTimesheet, formatDuration, leaveEntries, nonProjectEntries, weekDays } from "./timesheet";

const MON = "2026-11-30";

describe("weekDays", () => {
  it("runs Monday to Sunday", () => {
    expect(weekDays(MON)).toEqual(["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
  });
});

describe("buildTimesheet", () => {
  it("groups entries into rows with day and week totals, non-project first", () => {
    const sheet = buildTimesheet(
      [
        { kind: "task", projectLabel: "PAY · Payments", work: "PAY-2 Refunds", itemId: "b", date: "2026-12-01", hours: 4 },
        { kind: "task", projectLabel: "PAY · Payments", work: "PAY-2 Refunds", itemId: "b", date: "2026-12-02", hours: 2 },
        { kind: "non_project", projectLabel: "Non-project activity", work: "Standup", date: "2026-11-30", hours: 0.5 },
        { kind: "task", projectLabel: "PAY · Payments", work: "PAY-10 Later", itemId: "c", date: "2026-12-08", hours: 9 },
      ],
      MON,
    );
    expect(sheet.rows.map((r) => r.work)).toEqual(["Standup", "PAY-2 Refunds"]);
    expect(sheet.rows[1].hours).toEqual([0, 4, 2, 0, 0, 0, 0]);
    expect(sheet.rows[1].total).toBe(6);
    expect(sheet.dayTotals).toEqual([0.5, 4, 2, 0, 0, 0, 0]);
    expect(sheet.total).toBe(6.5);
  });
});

describe("nonProjectEntries", () => {
  it("places dated entries and repeats weekly ones on matching weekdays, skipping holidays", () => {
    const entries = nonProjectEntries(
      [
        { title: "Client demo", category: "pre_sales", date: "2026-12-02", weekday: null, hours: 2 },
        { title: "Standup", category: "internal_meeting", date: null, weekday: 1, hours: 0.5 },
        { title: "Training", category: "training", date: null, weekday: 3, hours: 1 },
      ],
      MON,
      new Set(["2026-12-02"]),
      (c) => c,
    );
    expect(entries.map((e) => `${e.work}@${e.date}`)).toEqual(["Client demo@2026-12-02", "Standup@2026-11-30"]);
  });
});

describe("leaveEntries", () => {
  it("turns full and half days into hours", () => {
    expect(leaveEntries([{ date: "2026-12-01", portion: 1 }, { date: "2026-12-02", portion: 0.5 }], 9).map((e) => e.hours)).toEqual([9, 4.5]);
  });
});

describe("formatDuration", () => {
  it("formats like a timesheet", () => {
    expect(formatDuration(0.5)).toBe("30m");
    expect(formatDuration(4)).toBe("4h 00m");
    expect(formatDuration(2.25)).toBe("2h 15m");
    expect(formatDuration(0)).toBe("–");
  });
});
