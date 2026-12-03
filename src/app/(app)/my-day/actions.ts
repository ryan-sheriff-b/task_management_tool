"use server";

// My Day actions: the daily update (FR-UPD-01/03) and non-project time (FR-AVL-02 input).

import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { dbFailure, NOT_FOUND_OR_DENIED, SIGNED_OUT, type ActionResult } from "@/lib/actions/result";
import { companyToday, leaveDateError } from "@/lib/domain/dates";
import { extractMentionKeys } from "@/lib/domain/mentions";
import { dailyUpdateSchema, firstIssue, formFields, idSchema, myLeaveSchema, nonProjectSchema } from "@/lib/validation/setup";

export async function saveDailyUpdate(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return SIGNED_OUT;
  const fields = formFields(formData);
  const parsed = dailyUpdateSchema.safeParse({
    yesterday: fields.yesterday ?? "",
    todayText: fields.todayText ?? "",
    blockersText: fields.blockersText ?? "",
    status: fields.status,
    todayItemIds: formData.getAll("todayItemIds").filter((v): v is string => typeof v === "string"),
  });
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  // Today's business date (company time zone); RLS checks the same rule (private.user_today, 0026).
  const date = companyToday();

  const supabase = await createClient();

  // Own open tasks mentioned under Today ("@PAY-12") join the Today picks, so they count in today's
  // availability and show on the standup. The database keeps picks to the person's own open tasks.
  const mentioned = extractMentionKeys(parsed.data.todayText);
  let todayItemIds = parsed.data.todayItemIds;
  if (mentioned.length > 0) {
    const { data: own, error: ownError } = await supabase
      .from("work_items")
      .select("id")
      .in("key", mentioned)
      .eq("assignee_id", user.id)
      .neq("status", "done");
    if (ownError) return dbFailure("saveDailyUpdate.mentions", ownError);
    todayItemIds = [...new Set([...todayItemIds, ...(own ?? []).map((r) => r.id)])].slice(0, 50);
  }

  const { error } = await supabase.from("daily_updates").upsert(
    {
      user_id: user.id,
      date,
      yesterday: parsed.data.yesterday,
      today_text: parsed.data.todayText,
      blockers_text: parsed.data.blockersText,
      status: parsed.data.status,
      today_item_ids: todayItemIds,
    },
    { onConflict: "user_id,date" },
  );
  if (error) return dbFailure("saveDailyUpdate", error);

  revalidatePath("/", "layout");
  return { ok: true, message: "Update saved." };
}

export async function addNonProjectTime(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return SIGNED_OUT;
  const parsed = nonProjectSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase.from("non_project_time").insert({
    user_id: user.id,
    title: parsed.data.title,
    description: parsed.data.description,
    category: parsed.data.category,
    hours: parsed.data.hours,
    date: parsed.data.date,
    weekday: parsed.data.weekday,
  });
  if (error) return dbFailure("addNonProjectTime", error);

  revalidatePath("/", "layout");
  return { ok: true, message: "Non-project time added." };
}

export async function removeNonProjectTime(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = idSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data, error } = await supabase.from("non_project_time").delete().eq("id", parsed.data.id).select("id");
  if (error) return dbFailure("removeNonProjectTime", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  revalidatePath("/", "layout");
  return { ok: true, message: "Removed." };
}

// ---------------------------------------------------------------------------
// Your own leave (FR-TEAM-03; NFR-07: no reason is recorded). RLS (migration 0015) lets people
// record, change and remove their own leave; project admins and system admins still can too.
// ---------------------------------------------------------------------------
export async function addMyLeave(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return SIGNED_OUT;
  const parsed = myLeaveSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { date, portion } = parsed.data;

  // Working days only, not in the past, at most a year ahead (the database checks the same, 0025).
  const dateError = leaveDateError(date, companyToday());
  if (dateError) return { ok: false, error: dateError };

  const supabase = await createClient();
  // One row per person per day: entering the same date again changes the portion.
  const { error } = await supabase
    .from("leave")
    .upsert({ user_id: user.id, date, portion }, { onConflict: "user_id,date" });
  if (error) return dbFailure("addMyLeave", error);

  revalidatePath("/", "layout");
  return { ok: true, message: "Leave saved." };
}

export async function removeMyLeave(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return SIGNED_OUT;
  const parsed = idSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("leave")
    .delete()
    .eq("id", parsed.data.id)
    .eq("user_id", user.id)
    .select("id");
  if (error) return dbFailure("removeMyLeave", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  revalidatePath("/", "layout");
  return { ok: true, message: "Leave removed." };
}
