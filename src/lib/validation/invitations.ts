import { z } from "zod";

// Input schemas for inviting people (migration 20261130000008). The RPCs decide who may invite;
// these only check the shape and the cross-field rules before the database is called.

const optionalUuid = z
  .string()
  .optional()
  .transform((value) => (value === undefined || value === "" ? null : value))
  .pipe(z.uuid().nullable());

export const inviteProjectRoleSchema = z.enum(["admin", "member"]);
export const inviteGlobalRoleSchema = z.enum(["user", "system_admin"]);

export const createInvitationSchema = z
  .object({
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(254, "Use 254 characters or fewer.")
      .pipe(z.email("Enter a valid email address.")),
    name: z
      .string()
      .trim()
      .max(120, "Use 120 characters or fewer.")
      .default("")
      .transform((value) => (value === "" ? null : value)),
    globalRole: inviteGlobalRoleSchema.default("user"),
    teamId: optionalUuid,
    leadId: optionalUuid,
    projects: z
      .array(z.object({ projectId: z.uuid("Choose a valid project."), role: inviteProjectRoleSchema }))
      .min(1, "Choose at least one project.")
      .max(100),
  })
  .refine((value) => value.leadId === null || value.teamId !== null, {
    message: "Choose a team before choosing its lead.",
    path: ["leadId"],
  });

export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;

/** The email a person signs in with on Google, passed as a login hint. Validated, never trusted. */
export const loginHintSchema = z.string().trim().max(254).pipe(z.email());

/** The invitation id from a login link: a uuid or nothing. */
export const inviteIdSchema = z.uuid();

/**
 * The team and lead picker sends one value, "teamId|leadId" (lead empty for "no lead").
 * An empty value means no team.
 */
export function splitTeamLead(value: string | undefined): { teamId: string | undefined; leadId: string | undefined } {
  if (!value) return { teamId: undefined, leadId: undefined };
  const [teamId = "", leadId = ""] = value.split("|");
  return { teamId: teamId || undefined, leadId: leadId || undefined };
}
