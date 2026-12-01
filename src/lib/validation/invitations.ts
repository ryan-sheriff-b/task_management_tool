import { z } from "zod";

// Input schemas for inviting people (migrations 0008 and 0011). The RPCs decide who may invite;
// these only check the shape before the database is called. People are organised by project:
// system admins may invite someone with no project yet ("Not on a project" on the Team Board);
// project admins must pick at least one of their projects (enforced by create_invitation).

export const inviteProjectRoleSchema = z.enum(["admin", "member"]);
export const inviteGlobalRoleSchema = z.enum(["user", "system_admin"]);

export const createInvitationSchema = z.object({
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
    projects: z
      .array(z.object({ projectId: z.uuid("Choose a valid project."), role: inviteProjectRoleSchema }))
      .max(100),
});

export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;

/** The email a person signs in with on Google, passed as a login hint. Validated, never trusted. */
export const loginHintSchema = z.string().trim().max(254).pipe(z.email());

/** The invitation id from a login link: a uuid or nothing. */
export const inviteIdSchema = z.uuid();
