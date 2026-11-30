import { describe, expect, it } from "vitest";
import {
  allocationSchema,
  createProjectSchema,
  leaveSchema,
  memberLeadSchema,
  teamSettingsSchema,
} from "./setup";

const projectId = "b0000000-0000-4000-8000-000000000001";
const userId = "10000000-0000-4000-8000-000000000005";

describe("setup validation", () => {
  it("normalises a project key to upper case", () => {
    const parsed = createProjectSchema.parse({ key: " pay ", name: "Payments", clientCode: "C-014" });
    expect(parsed.key).toBe("PAY");
  });

  it("rejects a project key that starts with a digit", () => {
    expect(createProjectSchema.safeParse({ key: "1PAY", name: "x", clientCode: "c" }).success).toBe(false);
  });

  it("accepts an open-ended allocation and rejects more than 100%", () => {
    const base = { projectId, userId, fromDate: "2026-12-01", toDate: "" };
    expect(allocationSchema.parse({ ...base, percent: "60" })).toMatchObject({ percent: 60, toDate: null });
    expect(allocationSchema.safeParse({ ...base, percent: "101" }).success).toBe(false);
    expect(allocationSchema.safeParse({ ...base, percent: "0" }).success).toBe(false);
  });

  it("rejects an allocation that ends before it starts", () => {
    const result = allocationSchema.safeParse({
      projectId,
      userId,
      percent: "50",
      fromDate: "2026-12-10",
      toDate: "2026-12-01",
    });
    expect(result.success).toBe(false);
  });

  it("only allows half or full days of leave", () => {
    expect(leaveSchema.parse({ projectId, userId, date: "2026-12-02", portion: "0.5" }).portion).toBe(0.5);
    expect(leaveSchema.safeParse({ projectId, userId, date: "2026-12-02", portion: "0.25" }).success).toBe(false);
  });

  it("treats an empty lead as 'no lead'", () => {
    expect(memberLeadSchema.parse({ teamId: projectId, userId, leadId: "" }).leadId).toBeNull();
  });

  it("validates the team time zone and standup time", () => {
    const base = { teamId: projectId, name: "Team", timeboxMin: "15" };
    expect(teamSettingsSchema.safeParse({ ...base, standupTime: "10:00", timezone: "Asia/Kolkata" }).success).toBe(true);
    expect(teamSettingsSchema.safeParse({ ...base, standupTime: "25:00", timezone: "Asia/Kolkata" }).success).toBe(false);
    expect(teamSettingsSchema.safeParse({ ...base, standupTime: "10:00", timezone: "Mars/Base" }).success).toBe(false);
  });
});
