import { describe, expect, it } from "vitest";
import {
  createProjectSchema,
  myLeaveSchema,
  projectSettingsSchema,
  startStandupSchema, CLIENT_CODE_PATTERN } from "./setup";

const projectId = "b0000000-0000-4000-8000-000000000001";

describe("setup validation", () => {
  it("normalises a project key to upper case", () => {
    const parsed = createProjectSchema.parse({ key: " pay ", name: "Payments" });
    expect(parsed.key).toBe("PAY");
  });

  it("does not take a client code (generated as INT-0001…) and recognises the format", () => {
    expect(createProjectSchema.parse({ key: "PAY", name: "Payments", clientCode: "X" })).not.toHaveProperty("clientCode");
    expect(CLIENT_CODE_PATTERN.test("INT-0003")).toBe(true);
    expect(CLIENT_CODE_PATTERN.test("INT-12345")).toBe(true);
    expect(CLIENT_CODE_PATTERN.test("INT-03")).toBe(false);
    expect(CLIENT_CODE_PATTERN.test("C-014")).toBe(false);
  });

  it("rejects a project key that starts with a digit", () => {
    expect(createProjectSchema.safeParse({ key: "1PAY", name: "x" }).success).toBe(false);
  });

  it("only allows half or full days of leave", () => {
    expect(myLeaveSchema.parse({ date: "2026-12-02", portion: "0.5" }).portion).toBe(0.5);
    expect(myLeaveSchema.safeParse({ date: "2026-12-02", portion: "0.25" }).success).toBe(false);
    expect(myLeaveSchema.safeParse({ date: "2026-02-30", portion: "1" }).success).toBe(false);
  });

  it("validates the project settings (no standup fields any more)", () => {
    const base = { projectId, name: "Payments", defaultEstimateH: "4", staleDays: "3" };
    expect(projectSettingsSchema.safeParse(base).success).toBe(true);
    expect(projectSettingsSchema.safeParse({ ...base, staleDays: "0" }).success).toBe(false);
  });

  it("starts a standup for one project or for everyone", () => {
    expect(startStandupSchema.safeParse({ projectId }).success).toBe(true);
    expect(startStandupSchema.safeParse({ projectId: "all" }).success).toBe(true);
    expect(startStandupSchema.safeParse({ projectId: "team-1" }).success).toBe(false);
  });
});
