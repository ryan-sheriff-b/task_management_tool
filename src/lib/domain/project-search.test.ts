import { describe, expect, it } from "vitest";
import { cleanSearch, nextSort, parseProjectListQuery, projectSearchFilter } from "./project-search";

describe("cleanSearch", () => {
  it("keeps letters, digits, spaces and name characters", () => {
    expect(cleanSearch("  Bamboohr   integ ")).toBe("Bamboohr integ");
    expect(cleanSearch("R&D / Ops-2.0 O'Neil")).toBe("R&D / Ops-2.0 O'Neil");
    expect(cleanSearch("Café Ümit")).toBe("Café Ümit");
  });
  it("drops characters that mean something in a database filter", () => {
    expect(cleanSearch('a,b)(c"d%e*f_g\\h:i')).toBe("a b c d e f g h i");
    expect(cleanSearch("name.ilike.*,key.eq.x")).toBe("name.ilike. key.eq.x");
  });
  it("limits the length and treats empty as no search", () => {
    expect(cleanSearch("x".repeat(80))).toHaveLength(60);
    expect(cleanSearch(undefined)).toBe("");
    expect(cleanSearch(" ,,, ")).toBe("");
  });
});

describe("parseProjectListQuery", () => {
  it("defaults to name A→Z with no search", () => {
    expect(parseProjectListQuery(undefined, undefined, undefined)).toEqual({ q: "", sort: "name", dir: "asc" });
  });
  it("accepts the three sortable columns and both directions", () => {
    expect(parseProjectListQuery("duco", "client", "desc")).toEqual({ q: "duco", sort: "client", dir: "desc" });
    expect(parseProjectListQuery("", "key", "asc").sort).toBe("key");
  });
  it("falls back on unknown sort values", () => {
    expect(parseProjectListQuery("", "id; drop", "sideways")).toEqual({ q: "", sort: "name", dir: "asc" });
  });
});

describe("projectSearchFilter", () => {
  it("matches the text in key, name or client code", () => {
    expect(projectSearchFilter("duc")).toBe('key.ilike."%duc%",name.ilike."%duc%",client_code.ilike."%duc%"');
  });
  it("is null without a search", () => {
    expect(projectSearchFilter("")).toBeNull();
  });
});

describe("nextSort", () => {
  it("flips the active column and starts other columns A→Z", () => {
    expect(nextSort({ q: "", sort: "name", dir: "asc" }, "name")).toBe("desc");
    expect(nextSort({ q: "", sort: "name", dir: "desc" }, "name")).toBe("asc");
    expect(nextSort({ q: "", sort: "name", dir: "desc" }, "key")).toBe("asc");
  });
});
