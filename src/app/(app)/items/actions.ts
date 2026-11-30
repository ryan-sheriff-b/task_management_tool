"use server";

// Work item, comment and blocker actions (FR-ITEM-01/02, FR-HIST-05, FR-BLK-01/02).
// History rows are written by DB triggers; these actions only change the item or blocker.
// Comments are the one exception the plan allows (item_events rows of type 'comment').

import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { dbFailure, NOT_FOUND_OR_DENIED, SIGNED_OUT, type ActionResult } from "@/lib/actions/result";
import {
  createItemSchema,
  firstIssue,
  formFields,
  itemCommentSchema,
  itemHoursSchema,
  itemStageSchema,
  raiseBlockerSchema,
  resolveBlockerSchema,
  updateItemSchema,
} from "@/lib/validation/setup";

/** Items appear on many screens (bucket, board, project, panel), so refresh them all. */
function refreshAll() {
  revalidatePath("/", "layout");
}

export async function createItem(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = createItemSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const v = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("work_items")
    .insert({
      project_id: v.projectId,
      title: v.title,
      type: v.type,
      assignee_id: v.assigneeId,
      stage: v.stage,
      estimate_h: v.estimateH,
      remaining_h: v.estimateH,
      due_date: v.dueDate,
      external_ref: v.externalRef,
    })
    .select("key")
    .single();
  if (error) {
    if (error.code === "23505") return { ok: false, error: "An item with that external reference already exists." };
    return dbFailure("createItem", error);
  }

  refreshAll();
  return { ok: true, message: `${data.key} created.` };
}

/** Full edit (lead / PM): title, type, assignee, stage, hours, due date, external ref. */
export async function updateItem(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = updateItemSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const v = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("work_items")
    .update({
      title: v.title,
      type: v.type,
      assignee_id: v.assigneeId,
      stage: v.stage,
      estimate_h: v.estimateH,
      remaining_h: v.remainingH,
      due_date: v.dueDate,
      external_ref: v.externalRef,
    })
    .eq("id", v.itemId)
    .select("id");
  if (error) return dbFailure("updateItem", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  refreshAll();
  return { ok: true, message: "Item saved." };
}

/** One-click stage change (FR-ITEM-02). */
export async function setItemStage(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = itemStageSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("work_items")
    .update({ stage: parsed.data.stage })
    .eq("id", parsed.data.itemId)
    .select("id");
  if (error) return dbFailure("setItemStage", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  refreshAll();
  return { ok: true, message: "Stage updated." };
}

/** Remaining hours (FR-ITEM-02). Empty clears it, so the estimate is used instead. */
export async function setItemRemaining(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = itemHoursSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("work_items")
    .update({ remaining_h: parsed.data.remainingH })
    .eq("id", parsed.data.itemId)
    .select("id");
  if (error) return dbFailure("setItemRemaining", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  refreshAll();
  return { ok: true, message: "Hours updated." };
}

/** Timeline comment (FR-HIST-05). The only app-side insert into item_events. */
export async function addItemComment(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return SIGNED_OUT;
  const parsed = itemCommentSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase.from("item_events").insert({
    work_item_id: parsed.data.itemId,
    event_type: "comment",
    actor_id: user.id,
    comment: parsed.data.comment,
  });
  if (error) return dbFailure("addItemComment", error);

  refreshAll();
  return { ok: true, message: "Comment added." };
}

export async function raiseBlocker(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return SIGNED_OUT;
  const parsed = raiseBlockerSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const v = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.from("blockers").insert({
    work_item_id: v.itemId,
    raised_by: user.id,
    description: v.description,
    category: v.category,
    owner_id: v.ownerId,
  });
  if (error) return dbFailure("raiseBlocker", error);

  refreshAll();
  return { ok: true, message: "Blocker raised." };
}

export async function resolveBlocker(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = resolveBlockerSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("blockers")
    .update({ resolved_at: new Date().toISOString(), note: parsed.data.note || null })
    .eq("id", parsed.data.blockerId)
    .is("resolved_at", null)
    .select("id");
  if (error) return dbFailure("resolveBlocker", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  refreshAll();
  return { ok: true, message: "Blocker resolved." };
}
