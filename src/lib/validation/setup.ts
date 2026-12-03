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

/**
 * Optional long text (task or project description): trimmed, Windows line endings normalised,
 * empty stored as null. The database enforces the same limits (migration 0032).
 */
function optionalLongText(max: number) {
  return z
    .string()
    .default("")
    .transform((value) => value.replace(/\r\n?/g, "\n").trim())
    .refine((value) => value.length <= max, `Use ${max} characters or fewer.`)
    .transform((value) => (value === "" ? null : value));
}
export const TASK_DESCRIPTION_MAX = 5000;
export const PROJECT_DESCRIPTION_MAX = 2000;
export const taskDescription = optionalLongText(TASK_DESCRIPTION_MAX);
export const projectDescription = optionalLongText(PROJECT_DESCRIPTION_MAX);

export const createProjectSchema = z.object({
  key: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9]{1,9}$/, "Use 2–10 capital letters or digits, starting with a letter."),
  name,
  clientCode: z.string().trim().min(1, "Enter a client code.").max(40),
  description: projectDescription,
});

export const projectSettingsSchema = z.object({
  projectId: uuid,
  name,
  clientCode: z.string().trim().min(1, "Enter a client code.").max(40),
  defaultEstimateH: z.coerce.number().positive("Must be more than 0.").max(999),
  staleDays: z.coerce.number().int("Use whole days.").min(1).max(60),
  description: projectDescription,
});

export const projectRoleSchema = z.enum(["admin", "member"]);

export const projectMemberSchema = z.object({
  projectId: uuid,
  userId: uuid,
  role: projectRoleSchema,
});

export const projectMemberKeySchema = z.object({ projectId: uuid, userId: uuid });

/** Your own leave, logged on My Day (FR-TEAM-03; no reason is recorded, NFR-07). */
export const myLeaveSchema = z.object({
  date: isoDate,
  portion: z.enum(["0.5", "1"]).transform(Number),
});

/** A company public holiday (FR-TEAM-04; migration 0028: weekdays only, name 1–80 characters). */
export const holidaySchema = z.object({
  date: isoDate,
  name: z.string().trim().min(1, "Enter the holiday's name.").max(80, "Use 80 characters or fewer."),
});
export const holidayDateSchema = z.object({ date: isoDate });

/** Archive or restore a project or a person (migration 0023; system admins only). */
const archiveFlag = z.enum(["archive", "restore"], { error: "Choose archive or restore." });
export const projectArchiveSchema = z.object({ projectId: uuid, action: archiveFlag });
export const userArchiveSchema = z.object({ userId: uuid, action: archiveFlag });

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
/**
 * A task estimate: empty (no estimate; the project default is used) or 0.25–999 hours in
 * quarter hours. The database enforces the same range (migration 0019).
 */
export const estimateHours = z
  .string()
  .trim()
  .transform((value) => (value === "" ? null : Number(value)))
  .refine((value) => value === null || Number.isFinite(value), "Enter the estimate as a number of hours, e.g. 1.5.")
  .refine((value) => value === null || (value >= 0.25 && value <= 999), "Enter an estimate from 0.25 to 999 hours.")
  .refine((value) => value === null || Number.isInteger(value * 4), "Use quarter hours, e.g. 1, 1.25, 1.5 or 1.75.");

export const itemTypeSchema = z.enum(["story", "bug", "task", "support"]);
/** Phase 1–7 (Backlog … UAT). */
export const stageSchema = z.coerce.number().int().min(1, "Choose a phase.").max(7, "Choose a phase.");
/** Status inside the phase. */
export const statusSchema = z.enum(["todo", "in_progress", "done"]);

export const createItemSchema = z.object({
  projectId: uuid,
  title: z.string().trim().min(1, "Enter a title.").max(300, "Use 300 characters or fewer."),
  type: itemTypeSchema,
  assigneeId: z
    .string()
    .transform((value) => (value === "" ? null : value))
    .pipe(uuid.nullable()),
  stage: stageSchema,
  status: statusSchema.default("todo"),
  estimateH: estimateHours,
  dueDate: optionalIsoDate,
  externalRef: z
    .string()
    .trim()
    .max(100)
    .transform((value) => (value === "" ? null : value)),
  description: taskDescription,
});

/** One field edited inline in the item panel. The database decides who may change which column. */
export const itemFieldSchema = z.discriminatedUnion("field", [
  z.object({ itemId: uuid, field: z.literal("title"), value: createItemSchema.shape.title }),
  z.object({ itemId: uuid, field: z.literal("type"), value: itemTypeSchema }),
  z.object({ itemId: uuid, field: z.literal("assigneeId"), value: createItemSchema.shape.assigneeId }),
  z.object({ itemId: uuid, field: z.literal("stage"), value: stageSchema }),
  z.object({ itemId: uuid, field: z.literal("status"), value: statusSchema }),
  z.object({ itemId: uuid, field: z.literal("estimateH"), value: estimateHours }),
  z.object({ itemId: uuid, field: z.literal("dueDate"), value: optionalIsoDate }),
  z.object({ itemId: uuid, field: z.literal("externalRef"), value: createItemSchema.shape.externalRef }),
  z.object({ itemId: uuid, field: z.literal("description"), value: taskDescription }),
]);
export type ItemField = z.infer<typeof itemFieldSchema>["field"];

export const itemStatusSchema = z.object({ itemId: uuid, status: statusSchema });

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
  // No separate blocker owner: the task's assignee is responsible (they may resolve, migration 0029).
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
