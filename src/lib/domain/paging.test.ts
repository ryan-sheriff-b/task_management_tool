import { describe, expect, it } from "vitest";
import { pageWindow } from "./paging";

describe("pageWindow", () => {
  it("starts on page 1 with 10 rows", () => {
    expect(pageWindow(37, 1, 10)).toEqual({ pages: 4, current: 1, start: 0, end: 10 });
  });
  it("shows the remainder on the last page", () => {
    expect(pageWindow(37, 4, 10)).toEqual({ pages: 4, current: 4, start: 30, end: 37 });
  });
  it("clamps a page past the end (e.g. after rows were removed)", () => {
    expect(pageWindow(12, 5, 10)).toEqual({ pages: 2, current: 2, start: 10, end: 12 });
  });
  it("has one empty page when there are no rows", () => {
    expect(pageWindow(0, 3, 10)).toEqual({ pages: 1, current: 1, start: 0, end: 0 });
  });
  it("treats page 0 or a bad size as page 1 / size 1", () => {
    expect(pageWindow(5, 0, 0)).toEqual({ pages: 5, current: 1, start: 0, end: 1 });
  });
});
