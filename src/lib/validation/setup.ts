import { z } from "zod";
import { isIsoDate } from "@/lib/domain/dates";

// Input schemas for the Block 2 setup screens (FR-TEAM-01/02/03/05/06).
// Server Actions parse FormData with these before calling Supabase; RLS is still the final gate.

const uuid = z.uuid();
const isoDate = z.string().trim().refine(isIsoDate, "Enter a valid date.");
const optionalIsoDate = z
  .string()
  .trim()
  .transform((value) => (value === "" ? null : value))
  .refine((value) => value === null || isIsoDate(value), "Enter a valid date.");
const name = z.string().trim().min(1, "Enter a name.").max(120, "Use 120 characters or fewer.");
const timeZone = z
  .string()
  .trim()
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, "Enter a valid time zone, for example Asia/Kolkata.");

export const createProjectSchema = z.object({
  key: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9]{1,9}$/, "Use 2–10 capital letters or digits, starting with a letter."),
  name,
  clientCode: z.string().trim().min(1, "Enter a client code.").max(40),
});

export const projectSettingsSchema = z.object({
  projectId: uuid,
  name,
  clientCode: z.string().trim().min(1, "Enter a client code.").max(40),
  defaultEstimateH: z.coerce.number().positive("Must be more than 0.").max(999),
  staleDays: z.coerce.number().int("Use whole days.").min(1).max(60),
});

export const projectRoleSchema = z.enum(["admin", "member"]);

export const projectMemberSchema = z.object({
  projectId: uuid,
  userId: uuid,
  role: projectRoleSchema,
});

export const projectMemberKeySchema = z.object({ projectId: uuid, userId: uuid });

export const allocationSchema = z
  .object({
    projectId: uuid,
    userId: uuid,
    percent: z.coerce.number().gt(0, "Must be more than 0%.").max(100, "Cannot be more than 100%."),
    fromDate: isoDate,
    toDate: optionalIsoDate,
  })
  .refine((value) => value.toDate === null || value.toDate >= value.fromDate, {
    message: "The end date must be on or after the start date.",
    path: ["toDate"],
  });

export const allocationUpdateSchema = allocationSchema.and(z.object({ allocationId: uuid }));

export const allocationKeySchema = z.object({ projectId: uuid, allocationId: uuid });

export const leaveSchema = z.object({
  projectId: uuid,
  userId: uuid,
  date: isoDate,
  portion: z.enum(["0.5", "1"]).transform(Number),
});

export const leaveKeySchema = z.object({ projectId: uuid, leaveId: uuid });

export const createTeamSchema = z.object({ name });

export const teamSettingsSchema = z.object({
  teamId: uuid,
  name,
  standupTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24-hour)."),
  timeboxMin: z.coerce.number().int().min(5, "At least 5 minutes.").max(120),
  timezone: timeZone,
});

export const teamPersonSchema = z.object({ teamId: uuid, userId: uuid });

export const memberLeadSchema = z.object({
  teamId: uuid,
  userId: uuid,
  leadId: z
    .string()
    .transform((value) => (value === "" ? null : value))
    .pipe(uuid.nullable()),
});

export const globalRoleSchema = z.object({
  userId: uuid,
  role: z.enum(["user", "system_admin"]),
});

/** FormData → plain object of string fields (files are ignored). */
export function formFields(formData: FormData): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && !key.startsWith("$ACTION")) fields[key] = value;
  }
  return fields;
}

/** The first validation message, for showing next to the form. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Check the values and try again.";
}
