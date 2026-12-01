"use server";

// System admin actions (FR-TEAM-01 users and roles). The profiles guard trigger refuses role
// changes from anyone but a system admin, and the change is written to audit_log (NFR-06).

import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { dbFailure, NOT_FOUND_OR_DENIED, SIGNED_OUT, type ActionResult } from "@/lib/actions/result";
import { firstIssue, formFields, globalRoleSchema, holidayDateSchema, holidaySchema, userArchiveSchema } from "@/lib/validation/setup";
import { COMPANY_HOLIDAY_LOCATION } from "@/lib/domain/dates";
import { weekdayOf } from "@/lib/domain/working-days";

export async function setGlobalRole(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return SIGNED_OUT;
  const parsed = globalRoleSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { userId, role } = parsed.data;

  if (userId === user.id) {
    return { ok: false, error: "You cannot change your own role. Ask another system admin." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .update({ global_role: role })
    .eq("id", userId)
    .select("id");
  if (error) return dbFailure("setGlobalRole", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  revalidatePath("/admin");
  return { ok: true, message: "Role updated." };
}

/**
 * Archive or restore a person (migration 0023; system admins only). Archiving removes them from
 * every active project, which unassigns their open tasks there (0022); completed work and history
 * stay. They can no longer be assigned or added to projects. Restoring does not re-add projects.
 */
export async function setUserArchived(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return SIGNED_OUT;
  const parsed = userArchiveSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { userId, action } = parsed.data;

  if (userId === user.id) return { ok: false, error: "You cannot archive yourself." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .update({ archived_at: action === "archive" ? new Date().toISOString() : null })
    .eq("id", userId)
    .select("id");
  if (error) return dbFailure("setUserArchived", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  revalidatePath("/", "layout");
  return {
    ok: true,
    message:
      action === "archive"
        ? "Person archived. They were removed from active projects and their open tasks there are unassigned."
        : "Person restored. Add them back to projects as needed.",
  };
}

/**
 * Add or rename a company public holiday (FR-TEAM-04; system admins only – RLS decides, audited
 * by trigger). Holidays are not working days for capacity, stale flags, days in phase and blocker
 * age. Weekends are never working days, so a holiday must be a weekday (the database checks too).
 */
export async function addHoliday(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = holidaySchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { date, name } = parsed.data;

  const weekday = weekdayOf(date);
  if (weekday === 0 || weekday === 6) {
    return { ok: false, error: "Saturdays and Sundays are already non-working days. Choose a weekday." };
  }

  const supabase = await createClient();
  // Entering the same date again renames it.
  const { data, error } = await supabase
    .from("holidays")
    .upsert({ location: COMPANY_HOLIDAY_LOCATION, date, name }, { onConflict: "location,date" })
    .select("date");
  if (error) return dbFailure("addHoliday", error);
  if (!data?.length) return { ok: false, error: "Only system admins can manage holidays." };

  revalidatePath("/", "layout");
  return { ok: true, message: `Holiday saved: ${name}.` };
}

export async function removeHoliday(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = holidayDateSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("holidays")
    .delete()
    .eq("location", COMPANY_HOLIDAY_LOCATION)
    .eq("date", parsed.data.date)
    .select("date");
  if (error) return dbFailure("removeHoliday", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  revalidatePath("/", "layout");
  return { ok: true, message: "Holiday removed." };
}

