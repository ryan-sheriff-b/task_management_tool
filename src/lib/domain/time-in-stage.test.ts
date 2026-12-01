import { describe, expect, it } from "vitest";
import { timeInStages } from "./time-in-stage";

const TZ = "Asia/Kolkata";
// 05:00 UTC = 10:30 IST, same calendar day in both zones.
const at = (date: string) => `${date}T05:00:00Z`;

describe("timeInStages (FR-HIST-03)", () => {
  const entries = [
    { stage: 1, at: at("2026-11-13") }, // Fri
    { stage: 2, at: at("2026-11-16") }, // Mon
    { stage: 4, at: at("2026-11-20") }, // Fri
    { stage: 5, at: at("2026-11-26") }, // Thu
  ];

  it("counts working days per stage, skipping the weekend, with the current stage up to today", () => {
    const segments = timeInStages(entries, "2026-11-30", TZ);
    expect(segments.map((s) => [s.stage, s.workingDays, s.current])).toEqual([
      [1, 1, false], // Fri → Mon
      [2, 4, false], // Mon → Fri
      [4, 4, false], // Fri → Thu (Mon, Tue, Wed, Thu)
      [5, 2, true], // Thu → Mon (Fri, Mon)
    ]);
  });

  it("sorts entries by time", () => {
    const shuffled = [entries[2], entries[0], entries[3], entries[1]];
    expect(timeInStages(shuffled, "2026-11-30", TZ).map((s) => s.stage)).toEqual([1, 2, 4, 5]);
  });

  it("counts blocked working days inside a segment", () => {
    const segments = timeInStages(entries, "2026-11-30", TZ, [
      { raisedAt: at("2026-11-24"), resolvedAt: at("2026-11-25") },
    ]);
    expect(segments.find((s) => s.stage === 4)?.blockedDays).toBe(1);
    expect(segments.find((s) => s.stage === 5)?.blockedDays).toBe(0);
  });

  it("treats an open blocker as running to today", () => {
    const segments = timeInStages(entries, "2026-11-30", TZ, [{ raisedAt: at("2026-11-27"), resolvedAt: null }]);
    expect(segments.at(-1)).toMatchObject({ stage: 5, current: true, blockedDays: 1 });
  });

  it("gives 0 days for a same-day move and handles a single entry", () => {
    expect(timeInStages([{ stage: 1, at: at("2026-11-30") }], "2026-11-30", TZ)).toEqual([
      { stage: 1, workingDays: 0, current: true, blockedDays: 0 },
    ]);
  });

  it("ends at completion: an old 'Done' entry or endAt closes the last phase", () => {
    const entries = [
      { stage: 4, at: at("2026-11-23") }, // Mon
      { stage: 8, at: at("2026-11-25") }, // Wed – old history: completed
    ];
    expect(timeInStages(entries, "2026-12-04", TZ)).toEqual([
      { stage: 4, workingDays: 2, current: false, blockedDays: 0 },
    ]);
    expect(timeInStages([{ stage: 4, at: at("2026-11-23") }], "2026-12-04", TZ, [], new Set(), at("2026-11-25"))).toEqual([
      { stage: 4, workingDays: 2, current: true, blockedDays: 0 },
    ]);
  });
});
