import { describe, expect, it } from "vitest";
import { itemFieldSchema } from "./setup";

const itemId = "11111111-1111-4111-8111-111111111111";

describe("itemFieldSchema (inline item edits)", () => {
  it("parses hours, treating empty as null", () => {
    expect(itemFieldSchema.parse({ itemId, field: "estimateH", value: "2.5" })).toEqual({ itemId, field: "estimateH", value: 2.5 });
    expect(itemFieldSchema.parse({ itemId, field: "estimateH", value: "" })).toEqual({ itemId, field: "estimateH", value: null });
  });

  it("rejects negative or non-numeric hours", () => {
    expect(itemFieldSchema.safeParse({ itemId, field: "estimateH", value: "-1" }).success).toBe(false);
    expect(itemFieldSchema.safeParse({ itemId, field: "estimateH", value: "abc" }).success).toBe(false);
    expect(itemFieldSchema.safeParse({ itemId, field: "remainingH", value: "2" }).success).toBe(false);
  });

  it("coerces phase and limits it to 1–7", () => {
    expect(itemFieldSchema.parse({ itemId, field: "stage", value: "4" })).toEqual({ itemId, field: "stage", value: 4 });
    expect(itemFieldSchema.safeParse({ itemId, field: "stage", value: "8" }).success).toBe(false);
  });

  it("accepts only known statuses and types", () => {
    expect(itemFieldSchema.safeParse({ itemId, field: "status", value: "done" }).success).toBe(true);
    expect(itemFieldSchema.safeParse({ itemId, field: "status", value: "closed" }).success).toBe(false);
    expect(itemFieldSchema.safeParse({ itemId, field: "type", value: "epic" }).success).toBe(false);
  });

  it("requires a title and maps an empty assignee or ref to null", () => {
    expect(itemFieldSchema.safeParse({ itemId, field: "title", value: "   " }).success).toBe(false);
    expect(itemFieldSchema.parse({ itemId, field: "assigneeId", value: "" })).toEqual({ itemId, field: "assigneeId", value: null });
    expect(itemFieldSchema.parse({ itemId, field: "externalRef", value: "" })).toEqual({ itemId, field: "externalRef", value: null });
  });

  it("rejects unknown fields and a bad item id", () => {
    expect(itemFieldSchema.safeParse({ itemId, field: "projectId", value: itemId }).success).toBe(false);
    expect(itemFieldSchema.safeParse({ itemId: "nope", field: "title", value: "x" }).success).toBe(false);
  });
});

describe("estimate validation", () => {
  const est = (value: string) => itemFieldSchema.safeParse({ itemId, field: "estimateH", value });
  it("accepts empty and quarter hours from 0.25 to 999", () => {
    expect(est("").success).toBe(true);
    expect(est("0.25").success).toBe(true);
    expect(est("1.75").success).toBe(true);
    expect(est("999").success).toBe(true);
  });
  it("rejects zero, too large and non-quarter values", () => {
    expect(est("0").success).toBe(false);
    expect(est("1000").success).toBe(false);
    expect(est("1.3").success).toBe(false);
  });
});
