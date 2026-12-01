import { describe, expect, it } from "vitest";
import { addDaysIso, dueDateError, isIsoDate, todayIn } from "./dates";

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
  it("rejects past dates", () => {
    expect(dueDateError("2026-11-30", "2026-12-01")).toBe("The due date cannot be in the past.");
  });
  it("rejects dates more than two years ahead (typos)", () => {
    expect(dueDateError("2028-12-01", "2026-12-01")).toBe("Choose a due date within the next 2 years.");
    expect(dueDateError("2028-11-30", "2026-12-01")).toBeNull();
  });
});
