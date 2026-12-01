"use server";

// Standup Mode actions (FR-STD-01..07). A standup covers one project (started by its project
// admin or a system admin) or everyone (system admins only); RLS in migration 0011 enforces this.
// Progress is saved as the standup runs, so a refresh does not lose attendance, timers or notes.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth/guards";
import { getViewer } from "@/lib/data/viewer";
import { closeStaleStandups, findOpenStandup } from "@/lib/data/standups";
import { createClient } from "@/lib/supabase/server";
import { dbFailure, NOT_FOUND_OR_DENIED, SIGNED_OUT, type ActionResult } from "@/lib/actions/result";
import { companyToday } from "@/lib/domain/dates";
import { firstIssue, formFields, standupProgressSchema, startStandupSchema } from "@/lib/validation/setup";

export async function startStandup(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return SIGNED_OUT;
  const parsed = startStandupSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { projectId } = parsed.data;

  const viewer = await getViewer();
  const supabase = await createClient();

  let insert: { project_id: string | null; date: string; created_by: string };
  if (projectId === "all") {
    if (!viewer.isSysadmin) {
      return { ok: false, error: "Only system administrators can start a standup for everyone." };
    }
    insert = { project_id: null, date: companyToday(), created_by: user.id };
  } else {
    if (!viewer.isSysadmin && !viewer.adminProjectIds.has(projectId)) {
      return { ok: false, error: "Only this project's leads can start its standup." };
    }
    const { data: project, error: projectError } = await supabase
      .from("projects")
      .select("timezone")
      .eq("id", projectId)
      .maybeSingle();
    if (projectError) return dbFailure("startStandup.project", projectError);
    if (!project) return NOT_FOUND_OR_DENIED;
    insert = { project_id: projectId, date: companyToday(), created_by: user.id };
  }

  // One standup in progress per project (and one for everyone), migration 0027: open the running
  // one instead of starting another. Stale sessions are closed first, by the database too.
  await closeStaleStandups();
  const running = await findOpenStandup(insert.project_id);
  if (running) redirect(`/standup/${running}`);

  const { data, error } = await supabase.from("standup_sessions").insert(insert).select("id").single();
  if (error) {
    if (error.code === "23505") {
      // Someone started it a moment ago.
      const started = await findOpenStandup(insert.project_id);
      if (started) redirect(`/standup/${started}`);
      return { ok: false, error: "A standup for this group is already in progress." };
    }
    return dbFailure("startStandup", error);
  }
  redirect(`/standup/${data.id}`);
}

export type StandupProgress = z.input<typeof standupProgressSchema>;

/** Called periodically and on every change while the standup runs. */
export async function saveStandupProgress(progress: StandupProgress): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = standupProgressSchema.safeParse(progress);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const v = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("standup_sessions")
    .update({ attendance: v.attendance, per_person_secs: v.perPersonSecs, parking_lot: v.parkingLot })
    .eq("id", v.sessionId)
    .is("ended_at", null)
    .select("id");
  if (error) return dbFailure("saveStandupProgress", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;
  return { ok: true };
}

const endSchema = z.object({ summary: z.string().max(20000) });

/** Saves the final progress and summary, and marks the session ended (FR-STD-05). */
export async function endStandup(progress: StandupProgress, summary: string): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = standupProgressSchema.safeParse(progress);
  const parsedSummary = endSchema.safeParse({ summary });
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  if (!parsedSummary.success) return { ok: false, error: firstIssue(parsedSummary.error) };
  const v = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("standup_sessions")
    .update({
      attendance: v.attendance,
      per_person_secs: v.perPersonSecs,
      parking_lot: v.parkingLot,
      summary: parsedSummary.data.summary,
      ended_at: new Date().toISOString(),
    })
    .eq("id", v.sessionId)
    .is("ended_at", null)
    .select("id");
  if (error) return dbFailure("endStandup", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  revalidatePath("/", "layout");
  return { ok: true, message: "Standup ended." };
}

const deleteStandupSchema = z.object({ sessionId: z.uuid() });

/**
 * Deletes a standup session (system admins only; RLS policy standup_sessions_delete_sysadmin
 * enforces it and an audit row is written by trigger). Daily updates are not touched.
 */
export async function deleteStandup(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = deleteStandupSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: "That standup was not found." };

  const viewer = await getViewer();
  if (!viewer.isSysadmin) return { ok: false, error: "Only system administrators can delete a standup." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("standup_sessions")
    .delete()
    .eq("id", parsed.data.sessionId)
    .select("id");
  if (error) return dbFailure("deleteStandup", error);
  if (!data || data.length === 0) return NOT_FOUND_OR_DENIED;

  revalidatePath("/board");
  revalidatePath("/my-day");
  return { ok: true, message: "Standup deleted." };
}
