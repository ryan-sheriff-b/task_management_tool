"use server";

// Work item, comment and blocker actions (FR-ITEM-01/02, FR-HIST-05, FR-BLK-01/02).
// History rows are written by DB triggers; these actions only change the item or blocker.
// Comments are the one exception the plan allows (item_events rows of type 'comment').

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth/guards";
import { getPlannedCap, getPlanningInput } from "@/lib/data/availability";
import { getItem, type WorkItem } from "@/lib/data/items";
import { DataError } from "@/lib/data/projects";
import { companyToday, dueDateError } from "@/lib/domain/dates";
import { checkPlannedLimit, loadWeekFor, loadWeekNote, type ItemLoadState } from "@/lib/domain/planned-limit";
import { countsInLoad } from "@/lib/domain/stages";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";
import { dbFailure, NOT_FOUND_OR_DENIED, SIGNED_OUT, type ActionResult } from "@/lib/actions/result";
import {
  createItemSchema,
  firstIssue,
  formFields,
  itemCommentSchema,
  itemFieldSchema,
  itemStatusSchema,
  raiseBlockerSchema,
  resolveBlockerSchema,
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
    const today = companyToday();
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
  const dueError = dueDateError(v.dueDate, companyToday());
  if (dueError) return { ok: false, error: dueError };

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
      description: v.description,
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

const FIELD_MESSAGE: Record<string, string> = {
  title: "Title saved.",
  type: "Type saved.",
  assigneeId: "Assignee saved.",
  stage: "Phase updated.",
  status: "Status updated.",
  estimateH: "Estimate saved.",
  dueDate: "Due date saved.",
  externalRef: "External ref saved.",
  description: "Description saved.",
};

/**
 * Inline edit of one field in the item panel (FR-ITEM-02). Validates the field, checks the
 * planned limit for changes that can add load, then updates that one column. RLS and the
 * work_items trigger decide who may change what (title/type/assignee/ref: lead or project admin).
 */
export async function updateItemField(input: { itemId: string; field: string; value: string }): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = itemFieldSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const v = parsed.data;

  const current = await getItem(v.itemId);
  if (!current) return NOT_FOUND_OR_DENIED;

  const after: ItemLoadState = stateOf(current);
  let assigneeId = current.assigneeId;
  let update: Database["public"]["Tables"]["work_items"]["Update"];
  switch (v.field) {
    case "title":
      update = { title: v.value };
      break;
    case "type":
      update = { type: v.value };
      break;
    case "externalRef":
      update = { external_ref: v.value };
      break;
    case "description":
      update = { description: v.value };
      break;
    case "assigneeId":
      assigneeId = v.value;
      update = { assignee_id: v.value };
      break;
    case "stage":
      after.stage = v.value;
      update = { stage: v.value };
      break;
    case "status":
      if (current.status === v.value) return { ok: true, message: FIELD_MESSAGE.status };
      after.status = v.value;
      // Reopening restores the estimate as planned hours (the database does the same).
      if (current.status === "done" && v.value !== "done") after.remainingH = current.estimateH;
      update = { status: v.value };
      break;
    case "estimateH":
      // One hours field: the database keeps hours left equal to the estimate on open tasks
      // (migration 0019), so planned load follows the estimate.
      after.estimateH = v.value;
      after.remainingH = v.value;
      update = { estimate_h: v.value };
      break;
    case "dueDate": {
      const dueError = dueDateError(v.value, companyToday());
      if (dueError) return { ok: false, error: dueError };
      after.dueDate = v.value;
      update = { due_date: v.value };
      break;
    }
  }

  if (v.field !== "title" && v.field !== "type" && v.field !== "externalRef" && v.field !== "description") {
    const limit = await plannedLimitError({
      assigneeId,
      itemId: current.id,
      before: assigneeId === current.assigneeId ? stateOf(current) : null,
      after,
    });
    if (limit) return limit;
  }

  const supabase = await createClient();
  const { data, error } = await supabase.from("work_items").update(update).eq("id", v.itemId).select("id");
  if (error) {
    if (error.code === "23505") return { ok: false, error: "An item with that external reference already exists." };
    return dbFailure("updateItemField", error);
  }
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  refreshAll();
  if (v.field === "dueDate" && countsInLoad(after.stage, after.status) && assigneeId) {
    const note = loadWeekNote(after.dueDate, companyToday());
    return { ok: true, message: `Due date saved. Its hours count in ${note}.` };
  }
  return { ok: true, message: FIELD_MESSAGE[v.field] };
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
      // Reopening restores the estimate as planned hours (migration 0019).
      after: { ...stateOf(current), status, remainingH: current.estimateH },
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

const deleteItemSchema = z.object({
  itemId: z.uuid(),
  confirmKey: z.string().trim().max(20),
});

/**
 * Permanently deletes a task (FR-ITEM-01) with its history, comments and blockers. Only the
 * project's Lead or a system admin, and not in an archived project (RLS policy, migration 0031);
 * the caller must type the task key to confirm. A snapshot is kept in the audit log by trigger.
 */
export async function deleteItem(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = deleteItemSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: "That task was not found." };

  const current = await getItem(parsed.data.itemId);
  if (!current) return NOT_FOUND_OR_DENIED;
  if (current.projectArchived) return { ok: false, error: "This project is archived; restore it before deleting tasks." };
  if (parsed.data.confirmKey.toUpperCase() !== current.key.toUpperCase()) {
    return { ok: false, error: `Type ${current.key} to confirm.` };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.from("work_items").delete().eq("id", current.id).select("id");
  if (error) return dbFailure("deleteItem", error);
  if (!data?.length) return { ok: false, error: "Only the project's Lead or a system admin can delete this task." };

  refreshAll();
  return { ok: true, message: `${current.key} deleted.` };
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
  // No row: already resolved, or the caller is not allowed (RLS, migration 0029).
  if (!data?.length) {
    return {
      ok: false,
      error:
        "This blocker could not be resolved. It may already be resolved, or only the person who raised it, the task's assignee or a project Lead can resolve it.",
    };
  }

  refreshAll();
  return { ok: true, message: "Blocker resolved." };
}
