import { describe, expect, it } from "vitest";
import { addDaysIso, addYearsIso, companyToday, dueDateError, isIsoDate, leaveDateError, todayIn } from "./dates";

describe("dates", () => {
  it("todayIn uses the viewer's time zone", () => {
    const now = new Date("2026-11-30T20:00:00Z");
    expect(todayIn("Asia/Kolkata", now)).toBe("2026-12-01");
    expect(todayIn("America/New_York", now)).toBe("2026-11-30");
  });

  it("addDaysIso crosses month and year ends", () => {
    expect(addDaysIso("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDaysIso("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysIso("2027-03-01", -1)).toBe("2027-02-28");
  });

  it("isIsoDate rejects impossible dates", () => {
    expect(isIsoDate("2026-02-28")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("30/11/2026")).toBe(false);
  });
});

describe("dueDateError", () => {
  it("allows no due date, today and later dates", () => {
    expect(dueDateError(null, "2026-12-01")).toBeNull();
    expect(dueDateError("2026-12-01", "2026-12-01")).toBeNull();
    expect(dueDateError("2027-06-30", "2026-12-01")).toBeNull();
  });
  it("allows past dates up to two years back (to record past tasks)", () => {
    expect(dueDateError("2026-11-30", "2026-12-01")).toBeNull();
    expect(dueDateError("2024-12-01", "2026-12-01")).toBeNull();
    expect(dueDateError("2024-11-30", "2026-12-01")).toBe("Choose a due date within the last 2 years.");
  });
  it("rejects dates more than two years ahead (typos)", () => {
    expect(dueDateError("2028-12-01", "2026-12-01")).toBe("Choose a due date within the next 2 years.");
    expect(dueDateError("2028-11-30", "2026-12-01")).toBeNull();
  });
});

describe("leaveDateError", () => {
  // 1 Dec 2026 is a Tuesday.
  it("allows today and future working days", () => {
    expect(leaveDateError("2026-12-01", "2026-12-01")).toBeNull();
    expect(leaveDateError("2026-12-04", "2026-12-01")).toBeNull(); // Friday
    expect(leaveDateError("2026-12-07", "2026-12-01")).toBeNull(); // Monday
  });
  it("rejects past dates", () => {
    expect(leaveDateError("2026-11-30", "2026-12-01")).toBe("Leave cannot be in the past.");
  });
  it("rejects Saturdays and Sundays", () => {
    const weekend = "Leave can only be taken on working days (Monday to Friday).";
    expect(leaveDateError("2026-12-05", "2026-12-01")).toBe(weekend);
    expect(leaveDateError("2026-12-06", "2026-12-01")).toBe(weekend);
  });
  it("allows up to one year ahead, not more", () => {
    expect(leaveDateError("2027-12-01", "2026-12-01")).toBeNull(); // Wednesday, exactly one year
    expect(leaveDateError("2027-12-02", "2026-12-01")).toBe("Leave can be planned up to one year ahead.");
  });
});

describe("addYearsIso", () => {
  it("clamps 29 February like Postgres", () => {
    expect(addYearsIso("2028-02-29", 1)).toBe("2029-02-28");
    expect(addYearsIso("2026-12-01", 1)).toBe("2027-12-01");
  });
});

describe("companyToday", () => {
  it("is the date in India for everyone (migration 0026)", () => {
    // 20:00 UTC on 30 Nov is already 1 Dec in India, whatever the viewer's own time zone.
    expect(companyToday(new Date("2026-11-30T20:00:00Z"))).toBe("2026-12-01");
    expect(companyToday(new Date("2026-11-30T18:00:00Z"))).toBe("2026-11-30");
  });
});

