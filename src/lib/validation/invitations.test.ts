import { describe, expect, it } from "vitest";
import { createInvitationSchema, loginHintSchema, splitTeamLead } from "./invitations";

const projectId = "b0000000-0000-4000-8000-000000000001";
const teamId = "c0000000-0000-4000-8000-000000000001";
const leadId = "10000000-0000-4000-8000-000000000003";

const base = {
  email: "Nina@Example.com ",
  name: "",
  globalRole: "user",
  teamId: undefined,
  leadId: undefined,
  projects: [{ projectId, role: "member" }],
};

describe("createInvitationSchema", () => {
  it("normalises the email to trimmed lower case and an empty name to null", () => {
    const parsed = createInvitationSchema.parse(base);
    expect(parsed.email).toBe("nina@example.com");
    expect(parsed.name).toBeNull();
  });

  it("rejects an address that is not an email", () => {
    expect(createInvitationSchema.safeParse({ ...base, email: "nina@" }).success).toBe(false);
    expect(createInvitationSchema.safeParse({ ...base, email: "not an email" }).success).toBe(false);
  });

  it("rejects a name longer than 120 characters", () => {
    expect(createInvitationSchema.safeParse({ ...base, name: "x".repeat(121) }).success).toBe(false);
  });

  it("defaults the global role to user and accepts system_admin", () => {
    expect(createInvitationSchema.parse(base).globalRole).toBe("user");
    expect(createInvitationSchema.parse({ ...base, globalRole: "system_admin" }).globalRole).toBe("system_admin");
    expect(createInvitationSchema.safeParse({ ...base, globalRole: "owner" }).success).toBe(false);
  });

  it("requires at least one project with a valid role", () => {
    expect(createInvitationSchema.safeParse({ ...base, projects: [] }).success).toBe(false);
    expect(createInvitationSchema.safeParse({ ...base, projects: [{ projectId, role: "owner" }] }).success).toBe(false);
    expect(createInvitationSchema.safeParse({ ...base, projects: [{ projectId: "nope", role: "admin" }] }).success).toBe(false);
  });

  it("accepts a team with a lead, and a team with no lead", () => {
    expect(createInvitationSchema.parse({ ...base, teamId, leadId }).leadId).toBe(leadId);
    expect(createInvitationSchema.parse({ ...base, teamId, leadId: undefined }).leadId).toBeNull();
  });

  it("rejects a lead without a team", () => {
    const result = createInvitationSchema.safeParse({ ...base, teamId: undefined, leadId });
    expect(result.success).toBe(false);
  });
});

describe("splitTeamLead", () => {
  it("reads the team and lead from the picker value", () => {
    expect(splitTeamLead(`${teamId}|${leadId}`)).toEqual({ teamId, leadId });
  });

  it("reads a team with no lead", () => {
    expect(splitTeamLead(`${teamId}|`)).toEqual({ teamId, leadId: undefined });
  });

  it("returns nothing for the no-team choice", () => {
    expect(splitTeamLead("")).toEqual({ teamId: undefined, leadId: undefined });
    expect(splitTeamLead(undefined)).toEqual({ teamId: undefined, leadId: undefined });
  });
});

describe("loginHintSchema", () => {
  it("accepts an email and rejects anything else", () => {
    expect(loginHintSchema.safeParse("nina@example.com").success).toBe(true);
    expect(loginHintSchema.safeParse("<script>").success).toBe(false);
    expect(loginHintSchema.safeParse("").success).toBe(false);
  });
});
