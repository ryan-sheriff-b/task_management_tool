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
  standupTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24-hour)."),
  timeboxMin: z.coerce.number().int().min(5, "At least 5 minutes.").max(120),
  timezone: timeZone,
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

// ---------------------------------------------------------------------------
// Blocks 3–6: items, updates, blockers, standups
// ---------------------------------------------------------------------------
const optionalHours = z
  .string()
  .trim()
  .transform((value) => (value === "" ? null : Number(value)))
  .refine((value) => value === null || (Number.isFinite(value) && value >= 0 && value <= 9999), "Enter hours from 0 to 9999.");

export const itemTypeSchema = z.enum(["story", "bug", "task", "support"]);
export const stageSchema = z.coerce.number().int().min(1).max(8);

export const createItemSchema = z.object({
  projectId: uuid,
  title: z.string().trim().min(1, "Enter a title.").max(300, "Use 300 characters or fewer."),
  type: itemTypeSchema,
  assigneeId: z
    .string()
    .transform((value) => (value === "" ? null : value))
    .pipe(uuid.nullable()),
  stage: stageSchema,
  estimateH: optionalHours,
  dueDate: optionalIsoDate,
  externalRef: z
    .string()
    .trim()
    .max(100)
    .transform((value) => (value === "" ? null : value)),
});

export const updateItemSchema = createItemSchema.omit({ projectId: true }).extend({
  itemId: uuid,
  remainingH: optionalHours,
});

export const itemStageSchema = z.object({ itemId: uuid, stage: stageSchema });

export const itemHoursSchema = z.object({
  itemId: uuid,
  remainingH: optionalHours,
});

export const itemCommentSchema = z.object({
  itemId: uuid,
  comment: z.string().trim().min(1, "Write a comment.").max(2000, "Use 2000 characters or fewer."),
});

export const blockerCategorySchema = z.enum([
  "dependency",
  "environment",
  "access",
  "requirement",
  "client",
  "technical",
  "other",
]);

export const raiseBlockerSchema = z.object({
  itemId: uuid,
  description: z.string().trim().min(1, "Describe the blocker.").max(1000),
  category: blockerCategorySchema,
  ownerId: z
    .string()
    .transform((value) => (value === "" ? null : value))
    .pipe(uuid.nullable()),
});

export const resolveBlockerSchema = z.object({
  blockerId: uuid,
  note: z.string().trim().max(1000).default(""),
});

export const dailyStatusSchema = z.enum(["on_track", "at_risk", "blocked", "on_leave"]);

export const dailyUpdateSchema = z.object({
  yesterday: z.string().trim().max(4000),
  blockersText: z.string().trim().max(2000),
  status: dailyStatusSchema,
  todayItemIds: z.array(uuid).max(50),
});

export const nonProjectSchema = z
  .object({
    category: z.enum(["training", "pre_sales", "internal_meeting", "interview", "other"]),
    hours: z.coerce.number().gt(0, "Must be more than 0 h.").max(24),
    date: optionalIsoDate,
    weekday: z
      .string()
      .transform((value) => (value === "" ? null : Number(value)))
      .refine((value) => value === null || (Number.isInteger(value) && value >= 1 && value <= 5), "Choose Monday to Friday."),
  })
  .refine((value) => (value.date === null) !== (value.weekday === null), {
    message: "Choose either a date or a weekly day, not both.",
    path: ["date"],
  });

export const idSchema = z.object({ id: uuid });

export const startStandupSchema = z.object({
  /** A project id, or "all" for a standup with everyone (system admins). */
  projectId: z.union([uuid, z.literal("all")]),
});

export const standupProgressSchema = z.object({
  sessionId: uuid,
  attendance: z.record(uuid, z.enum(["present", "late", "absent"])),
  perPersonSecs: z.record(uuid, z.number().int().min(0).max(24 * 3600)),
  parkingLot: z.array(z.string().trim().min(1).max(500)).max(50),
});

// ---------------------------------------------------------------------------
// Weekly allocation grid (FR-TEAM-02)
// ---------------------------------------------------------------------------
export const weekAllocationsSchema = z.object({
  weekStart: isoDate.refine((value) => new Date(`${value}T00:00:00Z`).getUTCDay() === 1, "The week must start on a Monday."),
  mode: z.enum(["week", "onward"]),
  cells: z
    .array(
      z.object({
        userId: uuid,
        projectId: uuid,
        percent: z.number({ error: "Enter a number from 0 to 100." }).min(0, "Use 0–100%.").max(100, "Use 0–100%."),
      }),
    )
    .min(1, "Change at least one allocation before saving.")
    .max(2000),
});

/** Reads the grid form: inputs `pct:<userId>:<projectId>` with their original value in `orig:<userId>:<projectId>`. */
export function changedAllocationCells(formData: FormData): { userId: string; projectId: string; percent: number }[] {
  const cells: { userId: string; projectId: string; percent: number }[] = [];
  for (const [key, value] of formData.entries()) {
    if (typeof value !== "string" || !key.startsWith("pct:")) continue;
    const [, userId, projectId] = key.split(":");
    const now = value.trim() === "" ? 0 : Number(value);
    const before = Number(formData.get(`orig:${userId}:${projectId}`) ?? 0);
    if (Number.isNaN(now) || now !== before) cells.push({ userId, projectId, percent: now });
  }
  return cells;
}
