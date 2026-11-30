import { describe, expect, it } from "vitest";
import { formatDuration, standupSummary } from "./summary";

describe("standupSummary", () => {
  const text = standupSummary({
    teamName: "Delivery team",
    date: "2026-11-30",
    leadName: "Lead One",
    timeboxMin: 15,
    perPersonBudgetSecs: 120,
    totalSecs: 16 * 60 + 5,
    members: [
      {
        name: "Arun",
        attendance: "present",
        status: "blocked",
        todayItems: ["PAY-1 Login page"],
        blockers: [{ description: "Waiting for API keys", ageDays: 1 }],
        spokeSecs: 150,
      },
      { name: "Meera", attendance: "absent", status: "no_update", todayItems: [], blockers: [], spokeSecs: 0 },
      { name: "Kiran", attendance: "late", status: "on_track", todayItems: [], blockers: [], spokeSecs: 60 },
      { name: "Rahul", attendance: "on_leave", status: "on_leave", todayItems: [], blockers: [], spokeSecs: 0 },
    ],
    parkingLot: ["Release date for RTL"],
  });

  it("covers attendance, status, today, blockers, overruns, parking lot and lead tag", () => {
    expect(text).toContain("Standup – Delivery team – 2026-11-30 (lead: Lead One)");
    expect(text).toContain("Duration 16:05 of 15:00 – over time");
    expect(text).toContain("Attendance: 2/3 (late: Kiran; absent: Meera; on leave: Rahul)");
    expect(text).toContain("Kiran – On track (late)");
    expect(text).toContain("Rahul – On leave");
    expect(text).toContain("Arun – Blocked");
    expect(text).toContain("  Today: PAY-1 Login page");
    expect(text).toContain("  Blocker (1 working day): Waiting for API keys");
    expect(text).toContain("Meera – Absent");
    expect(text).toContain("Open blockers: 1");
    expect(text).toContain("Over time: Arun 2:30");
    expect(text).toContain("  - Release date for RTL");
  });

  it("formats durations as m:ss", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(905)).toBe("15:05");
  });
});
