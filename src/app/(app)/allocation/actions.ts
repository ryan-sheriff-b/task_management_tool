"use server";

// Weekly allocation grid save (FR-TEAM-02). One RPC call = one transaction: the database applies
// every changed cell and checks the planned limit (default 80%) at commit, so either all cells are
// saved or none. RLS decides which projects the caller may change.

import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { dbFailure, SIGNED_OUT, type ActionResult } from "@/lib/actions/result";
import { changedAllocationCells, firstIssue, formFields, weekAllocationsSchema } from "@/lib/validation/setup";

export async function saveWeekAllocations(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const fields = formFields(formData);
  const parsed = weekAllocationsSchema.safeParse({
    weekStart: fields.weekStart,
    mode: fields.mode,
    cells: changedAllocationCells(formData),
  });
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { weekStart, mode, cells } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_week_allocations", {
    p_week_start: weekStart,
    p_mode: mode,
    p_cells: cells.map((c) => ({ user_id: c.userId, project_id: c.projectId, percent: c.percent })),
  });
  if (error) return dbFailure("saveWeekAllocations", error);

  revalidatePath("/", "layout");
  const n = Number(data ?? cells.length);
  return {
    ok: true,
    message: `Saved ${n} allocation${n === 1 ? "" : "s"} ${mode === "week" ? "for this week" : "from this week onwards"}.`,
  };
}
