import { describe, expect, it } from "vitest";
import { createProjectSchema, itemFieldSchema } from "./setup";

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

describe("description validation", () => {
  const desc = (value: string) => itemFieldSchema.safeParse({ itemId, field: "description", value });
  it("stores trimmed text and treats empty as no description", () => {
    expect(itemFieldSchema.parse({ itemId, field: "description", value: "  Line 1\r\nLine 2  " })).toEqual({
      itemId,
      field: "description",
      value: "Line 1\nLine 2",
    });
    expect(itemFieldSchema.parse({ itemId, field: "description", value: "   " })).toEqual({ itemId, field: "description", value: null });
  });
  it("rejects more than 5000 characters", () => {
    expect(desc("x".repeat(5000)).success).toBe(true);
    expect(desc("x".repeat(5001)).success).toBe(false);
  });
});

describe("project description", () => {
  it("is optional and limited to 2000 characters", () => {
    const base = { key: "PAY", name: "Payments", clientCode: "C-1" };
    expect(createProjectSchema.parse(base).description).toBeNull();
    expect(createProjectSchema.parse({ ...base, description: " Scope " }).description).toBe("Scope");
    expect(createProjectSchema.safeParse({ ...base, description: "x".repeat(2001) }).success).toBe(false);
  });
});
