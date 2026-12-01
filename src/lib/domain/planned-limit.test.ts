import { describe, expect, it } from "vitest";
import type { AvailabilityInput, AvailabilityItem } from "./availability";
import { checkPlannedLimit, loadWeekFor, loadWeekNote, remainingAfterEstimateChange, type ItemLoadState } from "./planned-limit";

// Week of Mon 7 Dec 2026: 5 days × 8 h = 40 h capacity; 80% limit = 32 h.
const TODAY = "2026-12-07";

function item(overrides: Partial<AvailabilityItem>): AvailabilityItem {
  return {
    id: "x",
    projectId: "pay",
    label: "PAY",
    stage: 4,
    remainingH: 10,
    estimateH: null,
    defaultEstimateH: 4,
    dueDate: "2026-12-10",
    pickedToday: false,
    ...overrides,
  };
}

const input = (items: AvailabilityItem[]): AvailabilityInput => ({
  hoursPerDay: 8,
  leave: [],
  nonProject: [],
  holidays: [],
  items,
  hasUpdateToday: false,
});

const state = (overrides: Partial<ItemLoadState>): ItemLoadState => ({
  stage: 4,
  remainingH: 10,
  estimateH: null,
  defaultEstimateH: 4,
  dueDate: "2026-12-10",
  ...overrides,
});

const base = [item({ id: "a", remainingH: 12 }), item({ id: "b", remainingH: 10 })]; // 22 h planned

describe("checkPlannedLimit", () => {
  it("allows exactly 80% (32 of 40 h)", () => {
    const r = checkPlannedLimit({
      input: input(base),
      today: TODAY,
      capPct: 80,
      personName: "Arun",
      change: { itemId: null, before: null, after: state({ remainingH: 10 }) },
    });
    expect(r.plannedH).toBe(32);
    expect(r.capacityH).toBe(40);
    expect(r.ok).toBe(true);
  });

  it("refuses just above 80% with a clear message", () => {
    const r = checkPlannedLimit({
      input: input(base),
      today: TODAY,
      capPct: 80,
      personName: "Arun Kumar",
      change: { itemId: null, before: null, after: state({ remainingH: 10.04 }) },
    });
    expect(r.ok).toBe(false);
    expect(r.message).toBe(
      "Arun Kumar would be at 80% planned (32 of 40 h) for 7–11 Dec; the limit is 80% so 20% stays free for ad hoc work.",
    );
    const bigger = checkPlannedLimit({
      input: input(base),
      today: TODAY,
      capPct: 80,
      personName: "Arun Kumar",
      change: { itemId: null, before: null, after: state({ remainingH: 15 }) },
    });
    expect(bigger.message).toContain("would be at 93% planned (37 of 40 h)");
  });

  it("counts moving an item from Backlog into a load stage", () => {
    const backlog = item({ id: "c", stage: 1, remainingH: 12 });
    const r = checkPlannedLimit({
      input: input([...base, backlog]),
      today: TODAY,
      capPct: 80,
      personName: "Arun",
      change: { itemId: "c", before: state({ stage: 1, remainingH: 12 }), after: state({ stage: 4, remainingH: 12 }) },
    });
    expect(r.plannedH).toBe(34);
    expect(r.ok).toBe(false);
  });

  it("always allows reducing hours, even when already above the limit", () => {
    const heavy = [item({ id: "a", remainingH: 30 }), item({ id: "b", remainingH: 10 })]; // 40 h = 100%
    const r = checkPlannedLimit({
      input: input(heavy),
      today: TODAY,
      capPct: 80,
      personName: "Arun",
      change: { itemId: "a", before: state({ remainingH: 30 }), after: state({ remainingH: 25 }) },
    });
    expect(r.ok).toBe(true);
  });

  it("always allows moving to Done or Backlog", () => {
    const heavy = [item({ id: "a", remainingH: 30 }), item({ id: "b", remainingH: 10 })];
    const done = checkPlannedLimit({
      input: input(heavy),
      today: TODAY,
      capPct: 80,
      personName: "Arun",
      change: { itemId: "a", before: state({ remainingH: 30 }), after: state({ status: "done", remainingH: 0 }) },
    });
    expect(done.ok).toBe(true);
  });

  it("checks the week of the due date, with leave reducing capacity", () => {
    const withLeave: AvailabilityInput = { ...input([]), leave: [{ date: "2026-12-16", portion: 1 }] };
    const r = checkPlannedLimit({
      input: withLeave,
      today: TODAY,
      capPct: 80,
      personName: "Arun",
      change: { itemId: null, before: null, after: state({ remainingH: 26, dueDate: "2026-12-17" }) },
    });
    expect(r.week).toEqual({ from: "2026-12-14", to: "2026-12-18" });
    expect(r.capacityH).toBe(32); // 4 days × 8 h
    expect(r.ok).toBe(false); // 26 of 32 h = 81%
  });

  it("counts overdue and undated items in the current week", () => {
    expect(loadWeekFor(null, TODAY)).toEqual({ from: "2026-12-07", to: "2026-12-11" });
    expect(loadWeekFor("2026-12-01", TODAY)).toEqual({ from: "2026-12-07", to: "2026-12-11" });
  });
});

describe("remainingAfterEstimateChange", () => {
  it("moves hours left by the same amount as the estimate", () => {
    expect(remainingAfterEstimateChange(2, 6, 2)).toBe(6);
    expect(remainingAfterEstimateChange(8, 10, 3)).toBe(5);
    expect(remainingAfterEstimateChange(8, 4, 3)).toBe(0);
  });
  it("keeps empty hours left empty (the estimate is then used directly)", () => {
    expect(remainingAfterEstimateChange(2, 6, null)).toBeNull();
  });
  it("leaves hours left alone when the estimate is cleared", () => {
    expect(remainingAfterEstimateChange(2, null, 1.5)).toBe(1.5);
  });
  it("uses the new estimate when there was none and nothing is left", () => {
    expect(remainingAfterEstimateChange(null, 5, 0)).toBe(5);
    expect(remainingAfterEstimateChange(null, 5, 2)).toBe(2);
  });
});

describe("loadWeekNote", () => {
  it("says this week for no due date, overdue or due this week", () => {
    expect(loadWeekNote(null, "2026-12-01")).toBe("this week");
    expect(loadWeekNote("2026-11-20", "2026-12-01")).toBe("this week");
    expect(loadWeekNote("2026-12-04", "2026-12-01")).toBe("this week");
  });
  it("names the later week a due date falls in", () => {
    expect(loadWeekNote("2026-12-09", "2026-12-01")).toBe("the week of 7–11 Dec");
  });
});
