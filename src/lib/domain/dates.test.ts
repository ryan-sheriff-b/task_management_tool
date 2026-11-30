import { describe, expect, it } from "vitest";
import { addDaysIso, isIsoDate, todayIn } from "./dates";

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
