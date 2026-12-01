import { describe, expect, it } from "vitest";
import { pageWindow, parsePageRequest, rangeFor, slicePage } from "./paging";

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

describe("parsePageRequest", () => {
  it("defaults to page 1 and 10 rows", () => {
    expect(parsePageRequest(undefined, undefined)).toEqual({ page: 1, size: 10 });
  });
  it("accepts a valid page and an allowed size", () => {
    expect(parsePageRequest("3", "25")).toEqual({ page: 3, size: 25 });
  });
  it("rejects bad pages and sizes outside the allowed list", () => {
    expect(parsePageRequest("0", "1000")).toEqual({ page: 1, size: 10 });
    expect(parsePageRequest("2.5", "abc")).toEqual({ page: 1, size: 10 });
    expect(parsePageRequest("-4", "50")).toEqual({ page: 1, size: 50 });
  });
});

describe("rangeFor", () => {
  it("gives inclusive database ranges", () => {
    expect(rangeFor({ page: 1, size: 10 })).toEqual({ from: 0, to: 9 });
    expect(rangeFor({ page: 3, size: 25 })).toEqual({ from: 50, to: 74 });
  });
});

describe("slicePage", () => {
  it("returns one page and clamps past the end", () => {
    const rows = Array.from({ length: 23 }, (_, i) => i);
    expect(slicePage(rows, { page: 3, size: 10 })).toEqual({ rows: [20, 21, 22], total: 23, page: 3, size: 10 });
    expect(slicePage(rows, { page: 9, size: 10 }).page).toBe(3);
  });
});
