"use server";

// Standup Mode actions (FR-STD-01..07). Progress is saved as the standup runs (session persistence,
// block 6), so a refresh or a dropped connection does not lose attendance, timers or notes.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { dbFailure, NOT_FOUND_OR_DENIED, SIGNED_OUT, type ActionResult } from "@/lib/actions/result";
import { todayIn } from "@/lib/domain/dates";
import { firstIssue, formFields, standupProgressSchema, startStandupSchema } from "@/lib/validation/setup";

export async function startStandup(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return SIGNED_OUT;
  const parsed = startStandupSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { teamId, leadId } = parsed.data;

  const supabase = await createClient();
  const { data: team, error: teamError } = await supabase.from("teams").select("timezone").eq("id", teamId).maybeSingle();
  if (teamError) return dbFailure("startStandup.team", teamError);
  if (!team) return NOT_FOUND_OR_DENIED;

  const { data, error } = await supabase
    .from("standup_sessions")
    .insert({ team_id: teamId, lead_id: leadId, date: todayIn(team.timezone), created_by: user.id })
    .select("id")
    .single();
  if (error) return dbFailure("startStandup", error);

  redirect(`/teams/${teamId}/standup/${data.id}`);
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
    .select("id, team_id");
  if (error) return dbFailure("endStandup", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  revalidatePath(`/teams/${data[0].team_id}`, "layout");
  return { ok: true, message: "Standup ended." };
}
