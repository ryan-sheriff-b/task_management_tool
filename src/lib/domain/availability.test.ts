import { describe, expect, it } from "vitest";
import {
  workDateOf,
  band,
  capacityForDays,
  dayCapacity,
  effectiveRemaining,
  parseAvailabilityInput,
  periodAvailability,
  roundPct,
  todayAvailability,
  type AvailabilityInput,
  type AvailabilityItem,
  type CapacityDay,
} from "./availability";

const workingDay: CapacityDay = { hoursPerDay: 8, leavePortion: 0, isHoliday: false, nonProjectHours: 0 };

describe("dayCapacity", () => {
  it("is the full day with no leave", () => {
    expect(dayCapacity(workingDay)).toBe(8);
  });

  it("is halved by half-day leave", () => {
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

  it("5 days at 8 h with 1 leave day gives 32 h", () => {
    expect(capacityForDays(week([{}, {}, { leavePortion: 1 }, {}, {}]))).toBe(32);
  });
});

describe("bands and rounding", () => {
  it("uses the unrounded value at the edges", () => {
    expect(band(79.99)).toBe("free");
    expect(band(80)).toBe("optimal");
    expect(band(100)).toBe("optimal");
    expect(band(100.01)).toBe("stretched");
    expect(band(110)).toBe("stretched");
    expect(band(110.01)).toBe("over");
  });

  it("rounds half up for display", () => {
    expect(roundPct(62.5)).toBe(63);
    expect(roundPct(93.75)).toBe(94);
    expect(roundPct(114.58)).toBe(115);
  });

  it("falls back remaining → estimate → project default and flags a missing estimate", () => {
    expect(effectiveRemaining({ remainingH: 3, estimateH: 5, defaultEstimateH: 4 })).toEqual({ hours: 3, estimateMissing: false });
    expect(effectiveRemaining({ remainingH: null, estimateH: 5, defaultEstimateH: 4 })).toEqual({ hours: 5, estimateMissing: false });
    expect(effectiveRemaining({ remainingH: null, estimateH: null, defaultEstimateH: 4 })).toEqual({ hours: 4, estimateMissing: true });
  });
});

// Spec 8.2: 8 h/day, PAY 60% / RTL 40%, 1 leave day, PAY load 22 h, RTL load 8 h.
const WEEK = { from: "2026-11-30", to: "2026-12-04" };
const TODAY = "2026-11-30";

function item(overrides: Partial<AvailabilityItem>): AvailabilityItem {
  return {
    id: "i",
    projectId: "pay",
    label: "PAY",
    stage: 4,
    remainingH: null,
    estimateH: null,
    defaultEstimateH: 4,
    dueDate: "2026-12-03",
    pickedToday: false,
    ...overrides,
  };
}

const example82: AvailabilityInput = {
  hoursPerDay: 8,
  leave: [{ date: "2026-12-02", portion: 1 }],
  nonProject: [],
  holidays: [],
  items: [
    item({ remainingH: 14 }),
    item({ remainingH: 8 }),
    item({ projectId: "rtl", label: "RTL", remainingH: 8 }),
    // Not counted: Backlog, Done, due next week.
    item({ stage: 1, remainingH: 50 }),
    item({ stage: 4, status: "done", remainingH: 50 }),
    item({ remainingH: 50, dueDate: "2026-12-09" }),
  ],
  hasUpdateToday: false,
};

describe("periodAvailability – task-hour capacity (allocation % removed)", () => {
  const result = periodAvailability(example82, WEEK, TODAY);
  const pay = result.byProject.find((p) => p.projectId === "pay")!;
  const rtl = result.byProject.find((p) => p.projectId === "rtl")!;

  it("capacity 32 (5 days × 8 h, 1 leave day), load 30, free 2", () => {
    expect(result.capacity).toBeCloseTo(32, 9);
    expect(result.load).toBe(30);
    expect(result.free).toBeCloseTo(2, 9);
  });

  it("94% Optimal overall", () => {
    expect(roundPct(result.utilisationPct)).toBe(94);
    expect(result.band).toBe("optimal");
  });

  it("per project: planned hours and share of the week (PAY 22 h = 69%, RTL 8 h = 25%)", () => {
    expect(pay.load).toBe(22);
    expect(roundPct(pay.sharePct)).toBe(69);
    expect(rtl.load).toBe(8);
    expect(roundPct(rtl.sharePct)).toBe(25);
    expect(result.byProject.map((p) => p.label)).toEqual(["PAY", "RTL"]);
  });

  it("2 h of non-project time brings capacity to 30", () => {
    const withNp = periodAvailability(
      { ...example82, nonProject: [{ date: "2026-11-30", weekday: null, hours: 2 }] },
      WEEK,
      TODAY,
    );
    expect(withNp.capacity).toBeCloseTo(30, 9);
  });

  it("recurring weekly non-project time applies on its weekday", () => {
    const withNp = periodAvailability(
      { ...example82, nonProject: [{ date: null, weekday: 1, hours: 2 }] },
      WEEK,
      TODAY,
    );
    expect(withNp.capacity).toBeCloseTo(30, 9);
  });

  it("items with no due date or overdue count in the current week only", () => {
    const input = { ...example82, items: [item({ remainingH: 5, dueDate: null }), item({ remainingH: 3, dueDate: "2026-11-20" })] };
    expect(periodAvailability(input, WEEK, TODAY).load).toBe(8);
    expect(periodAvailability(input, { from: "2026-12-07", to: "2026-12-11" }, TODAY).load).toBe(0);
  });

  it("counts a missing estimate at the project default and reports it", () => {
    const input = { ...example82, items: [item({})] };
    const r = periodAvailability(input, WEEK, TODAY);
    expect(r.load).toBe(4);
    expect(r.estimateMissingCount).toBe(1);
  });
});

describe("todayAvailability (D4)", () => {
  it("uses today's picks when there is an update", () => {
    const input = {
      ...example82,
      hasUpdateToday: true,
      items: [item({ remainingH: 3, pickedToday: true }), item({ remainingH: 9, pickedToday: false })],
    };
    const r = todayAvailability(input, TODAY);
    expect(r.capacity).toBeCloseTo(8, 9);
    expect(r.load).toBe(3);
    expect(r.free).toBeCloseTo(5, 9);
  });

  it("falls back to items due today or overdue without an update", () => {
    const input = {
      ...example82,
      items: [item({ remainingH: 2, dueDate: TODAY }), item({ remainingH: 1, dueDate: "2026-11-27" }), item({ remainingH: 9 })],
    };
    expect(todayAvailability(input, TODAY).load).toBe(3);
  });

  it("is zero capacity on a leave day", () => {
    expect(todayAvailability(example82, "2026-12-02").capacity).toBe(0);
  });
});

describe("parseAvailabilityInput", () => {
  it("parses the RPC shape including masked projects", () => {
    const parsed = parseAvailabilityInput({
      hours_per_day: "7.5",
      leave: [{ date: "2026-12-02", portion: "0.5" }],
      non_project: [{ date: null, weekday: 1, hours: "1" }],
      holidays: ["2026-12-25"],
      items: [{ id: null, project_id: null, label: "C-099", stage: 4, remaining_h: null, estimate_h: "3", default_estimate_h: "4", due_date: null, picked_today: false }],
      has_update_today: true,
    });
    expect(parsed.hoursPerDay).toBe(7.5);
    expect(parsed.items[0]).toMatchObject({ estimateH: 3, remainingH: null, projectId: null });
    expect(parsed.hasUpdateToday).toBe(true);
  });
});

describe("completed work counts as time spent (migration 0035)", () => {
  it("workDateOf uses an earlier due date, else the completion day", () => {
    expect(workDateOf("2026-12-01", "2026-12-03")).toBe("2026-12-01");
    expect(workDateOf("2026-12-10", "2026-12-03")).toBe("2026-12-03");
    expect(workDateOf(null, "2026-12-03")).toBe("2026-12-03");
  });

  const base: AvailabilityInput = { hoursPerDay: 9, leave: [], nonProject: [], holidays: [], items: [], hasUpdateToday: false };

  it("counts done tasks on their work date in any phase, using the estimate", () => {
    const input: AvailabilityInput = {
      ...base,
      items: [
        item({ stage: 1, status: "done", estimateH: 3, remainingH: null, workDate: "2026-12-01" }),
        item({ stage: 4, status: "done", estimateH: null, remainingH: null, workDate: "2026-12-02" }),
        item({ stage: 4, status: "done", estimateH: 5, remainingH: null, workDate: "2026-12-08" }),
        item({ stage: 4, remainingH: 2, dueDate: "2026-12-03" }),
      ],
    };
    const week = periodAvailability(input, WEEK, TODAY);
    expect(week.load).toBe(3 + 4 + 2);
    expect(week.doneLoad).toBe(7);
    expect(week.estimateMissingCount).toBe(1);
  });

  it("counts work completed today in today's view", () => {
    const input: AvailabilityInput = {
      ...base,
      items: [
        item({ status: "done", estimateH: 2, remainingH: null, workDate: TODAY }),
        item({ status: "done", estimateH: 6, remainingH: null, workDate: "2026-12-01" }),
      ],
    };
    const day = todayAvailability(input, TODAY);
    expect(day.load).toBe(2);
    expect(day.doneLoad).toBe(2);
  });

  it("reads done items from the RPC with their estimate, not the zero remaining", () => {
    const parsed = parseAvailabilityInput({
      items: [{ stage: 1, status: "done", remaining_h: 0, estimate_h: 3, default_estimate_h: 4, work_date: "2026-12-01" }],
    });
    expect(parsed.items[0]).toMatchObject({ status: "done", remainingH: null, estimateH: 3, workDate: "2026-12-01" });
  });
});
