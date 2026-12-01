"use server";

// Work item, comment and blocker actions (FR-ITEM-01/02, FR-HIST-05, FR-BLK-01/02).
// History rows are written by DB triggers; these actions only change the item or blocker.
// Comments are the one exception the plan allows (item_events rows of type 'comment').

import { revalidatePath } from "next/cache";
import { getProfile, getSessionUser } from "@/lib/auth/guards";
import { getPlannedCap, getPlanningInput } from "@/lib/data/availability";
import { getItem, type WorkItem } from "@/lib/data/items";
import { DataError } from "@/lib/data/projects";
import { todayIn } from "@/lib/domain/dates";
import { checkPlannedLimit, loadWeekFor, type ItemLoadState } from "@/lib/domain/planned-limit";
import { createClient } from "@/lib/supabase/server";
import { dbFailure, NOT_FOUND_OR_DENIED, SIGNED_OUT, type ActionResult } from "@/lib/actions/result";
import {
  createItemSchema,
  firstIssue,
  formFields,
  itemCommentSchema,
  itemHoursSchema,
  itemStageSchema,
  itemStatusSchema,
  raiseBlockerSchema,
  resolveBlockerSchema,
  updateItemSchema,
} from "@/lib/validation/setup";

/** Items appear on many screens (bucket, board, project, panel), so refresh them all. */
function refreshAll() {
  revalidatePath("/", "layout");
}

function stateOf(item: WorkItem): ItemLoadState {
  return {
    stage: item.stage,
    status: item.status,
    remainingH: item.remainingH,
    estimateH: item.estimateH,
    defaultEstimateH: item.defaultEstimateH,
    dueDate: item.dueDate,
  };
}

/**
 * Planned-load limit (default 80%, 20% kept free for ad hoc work), checked BEFORE a change that
 * adds hours to the assignee's week. Returns an error result to send back, or null to go ahead.
 * Changes that do not add load (fewer hours, Backlog, completing a task) are never blocked.
 */
async function plannedLimitError(args: {
  assigneeId: string | null;
  itemId: string | null;
  before: ItemLoadState | null;
  after: ItemLoadState;
}): Promise<ActionResult> {
  const { assigneeId, itemId, before, after } = args;
  // Backlog and completed tasks add no planned load.
  if (!assigneeId || after.stage < 2 || after.stage > 7 || after.status === "done") return null;
  try {
    const profile = await getProfile();
    const today = todayIn(profile.timezone);
    const [cap, planning] = await Promise.all([getPlannedCap(), getPlanningInput(assigneeId, loadWeekFor(after.dueDate, today))]);
    if (!planning) {
      // The caller cannot see this person's load; the database's own rules still apply to the write.
      console.warn("[action] planned limit skipped: assignee not visible", { itemId });
      return null;
    }
    const result = checkPlannedLimit({
      input: planning.input,
      today: planning.today,
      capPct: cap,
      personName: planning.name,
      change: { itemId, before, after },
    });
    return result.ok ? null : { ok: false, error: result.message };
  } catch (error) {
    if (error instanceof DataError) return { ok: false, error: error.message };
    throw error;
  }
}

export async function createItem(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = createItemSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const v = parsed.data;

  const supabase = await createClient();
  if (v.assigneeId && v.stage >= 2 && v.stage <= 7 && v.status !== "done") {
    const { data: project } = await supabase.from("projects").select("default_estimate_h").eq("id", v.projectId).maybeSingle();
    const limit = await plannedLimitError({
      assigneeId: v.assigneeId,
      itemId: null,
      before: null,
      after: {
        stage: v.stage,
        status: v.status,
        remainingH: v.estimateH,
        estimateH: v.estimateH,
        defaultEstimateH: Number(project?.default_estimate_h ?? 4),
        dueDate: v.dueDate,
      },
    });
    if (limit) return limit;
  }

  const { data, error } = await supabase
    .from("work_items")
    .insert({
      project_id: v.projectId,
      title: v.title,
      type: v.type,
      assignee_id: v.assigneeId,
      stage: v.stage,
      status: v.status,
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

  const current = await getItem(v.itemId);
  if (!current) return NOT_FOUND_OR_DENIED;
  const limit = await plannedLimitError({
    assigneeId: v.assigneeId,
    itemId: current.id,
    before: current.assigneeId === v.assigneeId ? stateOf(current) : null,
    after: {
      stage: v.stage,
      status: v.status,
      remainingH: v.remainingH,
      estimateH: v.estimateH,
      defaultEstimateH: current.defaultEstimateH,
      dueDate: v.dueDate,
    },
  });
  if (limit) return limit;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("work_items")
    .update({
      title: v.title,
      type: v.type,
      assignee_id: v.assigneeId,
      stage: v.stage,
      status: v.status,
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

/** Move a task to another phase (FR-ITEM-02). */
export async function setItemStage(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = itemStageSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const current = await getItem(parsed.data.itemId);
  if (!current) return NOT_FOUND_OR_DENIED;
  const limit = await plannedLimitError({
    assigneeId: current.assigneeId,
    itemId: current.id,
    before: stateOf(current),
    after: { ...stateOf(current), stage: parsed.data.stage },
  });
  if (limit) return limit;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("work_items")
    .update({ stage: parsed.data.stage })
    .eq("id", parsed.data.itemId)
    .select("id");
  if (error) return dbFailure("setItemStage", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  refreshAll();
  return { ok: true, message: "Phase updated." };
}

const STATUS_MESSAGE: Record<"todo" | "in_progress" | "done", string> = {
  todo: "Moved back to To do.",
  in_progress: "Started.",
  done: "Completed.",
};

/**
 * One-click status inside the phase (FR-ITEM-02): Start (To do → In progress), Done (completes the
 * task in its phase), Back to To do, Reopen (Done → In progress). The database keeps closed_at and
 * history in step. Reopening adds load back, so the planned limit is checked then.
 */
export async function setItemStatus(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = itemStatusSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { itemId, status } = parsed.data;

  const current = await getItem(itemId);
  if (!current) return NOT_FOUND_OR_DENIED;
  if (current.status === status) return { ok: true, message: STATUS_MESSAGE[status] };

  if (current.status === "done") {
    const limit = await plannedLimitError({
      assigneeId: current.assigneeId,
      itemId: current.id,
      before: stateOf(current),
      after: { ...stateOf(current), status },
    });
    if (limit) return limit;
  }

  const supabase = await createClient();
  const { data, error } = await supabase.from("work_items").update({ status }).eq("id", itemId).select("id");
  if (error) return dbFailure("setItemStatus", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  refreshAll();
  return { ok: true, message: STATUS_MESSAGE[status] };
}

/** Remaining hours (FR-ITEM-02). Empty clears it, so the estimate is used instead. */
export async function setItemRemaining(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = itemHoursSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const current = await getItem(parsed.data.itemId);
  if (!current) return NOT_FOUND_OR_DENIED;
  const limit = await plannedLimitError({
    assigneeId: current.assigneeId,
    itemId: current.id,
    before: stateOf(current),
    after: { ...stateOf(current), remainingH: parsed.data.remainingH },
  });
  if (limit) return limit;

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
