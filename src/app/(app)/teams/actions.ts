"use server";

// Team setup actions (FR-TEAM-01 teams, FR-TEAM-05 several leads, FR-TEAM-06 one lead per member).
// zod validates input; RLS and triggers decide who may write.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { dbFailure, NOT_FOUND_OR_DENIED, SIGNED_OUT, type ActionResult } from "@/lib/actions/result";
import {
  createTeamSchema,
  firstIssue,
  formFields,
  memberLeadSchema,
  teamPersonSchema,
  teamSettingsSchema,
} from "@/lib/validation/setup";

function teamPath(teamId: string) {
  return `/teams/${teamId}`;
}

export async function createTeam(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = createTeamSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("teams")
    .insert({ name: parsed.data.name })
    .select("id")
    .single();
  if (error) return dbFailure("createTeam", error);

  revalidatePath("/teams");
  redirect(teamPath(data.id));
}

export async function updateTeamSettings(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = teamSettingsSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { teamId, name, standupTime, timeboxMin, timezone } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("teams")
    .update({ name, standup_time: standupTime, timebox_min: timeboxMin, timezone })
    .eq("id", teamId)
    .select("id");
  if (error) return dbFailure("updateTeamSettings", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  revalidatePath(teamPath(teamId));
  return { ok: true, message: "Team settings saved." };
}

export async function addTeamLead(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = teamPersonSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { teamId, userId } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.from("team_leads").insert({ team_id: teamId, user_id: userId });
  if (error) {
    if (error.code === "23505") return { ok: false, error: "That person is already a lead of this team." };
    return dbFailure("addTeamLead", error);
  }

  revalidatePath(teamPath(teamId));
  return { ok: true, message: "Lead added." };
}

export async function removeTeamLead(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = teamPersonSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { teamId, userId } = parsed.data;

  const supabase = await createClient();
  // Members led by this person keep their place in the team; their lead is cleared by the FK.
  const { data, error } = await supabase
    .from("team_leads")
    .delete()
    .eq("team_id", teamId)
    .eq("user_id", userId)
    .select("user_id");
  if (error) return dbFailure("removeTeamLead", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  revalidatePath(teamPath(teamId));
  return { ok: true, message: "Lead removed. Reassign their members to another lead." };
}

export async function addTeamMember(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = memberLeadSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { teamId, userId, leadId } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase
    .from("team_members")
    .insert({ team_id: teamId, user_id: userId, lead_id: leadId });
  if (error) {
    if (error.code === "23505") return { ok: false, error: "That person is already in this team." };
    return dbFailure("addTeamMember", error);
  }

  revalidatePath(teamPath(teamId));
  return { ok: true, message: "Member added." };
}

export async function removeTeamMember(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = teamPersonSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { teamId, userId } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("team_members")
    .delete()
    .eq("team_id", teamId)
    .eq("user_id", userId)
    .select("user_id");
  if (error) return dbFailure("removeTeamMember", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  revalidatePath(teamPath(teamId));
  return { ok: true, message: "Member removed." };
}

export async function setMemberLead(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = memberLeadSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { teamId, userId, leadId } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("team_members")
    .update({ lead_id: leadId })
    .eq("team_id", teamId)
    .eq("user_id", userId)
    .select("user_id");
  if (error) {
    if (error.code === "23503") return { ok: false, error: "Choose a lead of this team." };
    return dbFailure("setMemberLead", error);
  }
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  revalidatePath(teamPath(teamId));
  return { ok: true, message: "Lead updated." };
}
