import { describe, expect, it } from "vitest";
import { findOverAllocations } from "./allocation";

describe("findOverAllocations (FR-TEAM-02)", () => {
  it("returns nothing for the 8.2 split of 60/40", () => {
    expect(
      findOverAllocations([
        { percent: 60, fromDate: "2026-11-30", toDate: null },
        { percent: 40, fromDate: "2026-11-30", toDate: null },
      ]),
    ).toEqual([]);
  });

  it("treats exactly 100% as allowed", () => {
    expect(
      findOverAllocations([
        { percent: 33.33, fromDate: "2026-12-01", toDate: null },
        { percent: 33.33, fromDate: "2026-12-01", toDate: null },
        { percent: 33.34, fromDate: "2026-12-01", toDate: null },
      ]),
    ).toEqual([]);
  });

  it("flags only the overlapping days", () => {
    expect(
      findOverAllocations([
        { percent: 60, fromDate: "2026-12-01", toDate: "2026-12-31" },
        { percent: 50, fromDate: "2026-12-15", toDate: "2027-01-15" },
      ]),
    ).toEqual([{ fromDate: "2026-12-15", toDate: "2026-12-31", totalPercent: 110 }]);
  });

  it("reports an open-ended over-allocation with a null end", () => {
    expect(
      findOverAllocations([
        { percent: 80, fromDate: "2026-12-01", toDate: null },
        { percent: 30, fromDate: "2027-01-01", toDate: null },
      ]),
    ).toEqual([{ fromDate: "2027-01-01", toDate: null, totalPercent: 110 }]);
  });

  it("splits runs with different totals and merges runs with the same total", () => {
    expect(
      findOverAllocations([
        { percent: 70, fromDate: "2026-12-01", toDate: "2026-12-20" },
        { percent: 40, fromDate: "2026-12-05", toDate: "2026-12-10" },
        { percent: 50, fromDate: "2026-12-11", toDate: "2026-12-12" },
        { percent: 10, fromDate: "2026-12-11", toDate: "2026-12-12" },
      ]),
    ).toEqual([
      { fromDate: "2026-12-05", toDate: "2026-12-10", totalPercent: 110 },
      { fromDate: "2026-12-11", toDate: "2026-12-12", totalPercent: 130 },
    ]);
  });

  it("handles a one-day allocation that crosses a month end", () => {
    expect(
      findOverAllocations([
        { percent: 100, fromDate: "2026-11-01", toDate: null },
        { percent: 10, fromDate: "2026-11-30", toDate: "2026-11-30" },
      ]),
    ).toEqual([{ fromDate: "2026-11-30", toDate: "2026-11-30", totalPercent: 110 }]);
  });

  it("flags totals above a custom planned limit such as 80%", () => {
    const intervals = [
      { percent: 60, fromDate: "2026-12-01", toDate: null },
      { percent: 30, fromDate: "2026-12-07", toDate: "2026-12-11" },
    ];
    expect(findOverAllocations(intervals)).toEqual([]);
    expect(findOverAllocations(intervals, 80)).toEqual([{ fromDate: "2026-12-07", toDate: "2026-12-11", totalPercent: 90 }]);
    expect(findOverAllocations([{ percent: 80, fromDate: "2026-12-01", toDate: null }], 80)).toEqual([]);
  });
});
