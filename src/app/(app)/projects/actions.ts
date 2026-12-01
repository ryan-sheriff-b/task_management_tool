"use server";

// Project setup actions (FR-TEAM-02, FR-TEAM-03, FR-SDLC-05 settings). Every action validates
// input with zod and calls Supabase with the user's session, so RLS and triggers decide.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { dbFailure, NOT_FOUND_OR_DENIED, SIGNED_OUT, type ActionResult } from "@/lib/actions/result";
import {
  allocationKeySchema,
  allocationSchema,
  allocationUpdateSchema,
  createProjectSchema,
  firstIssue,
  formFields,
  leaveKeySchema,
  leaveSchema,
  projectMemberKeySchema,
  projectMemberSchema,
  projectSettingsSchema,
} from "@/lib/validation/setup";

function projectPath(projectId: string) {
  return `/projects/${projectId}`;
}

export async function createProject(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = createProjectSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .insert({ key: parsed.data.key, name: parsed.data.name, client_code: parsed.data.clientCode })
    .select("id")
    .single();
  if (error) return dbFailure("createProject", error);

  revalidatePath("/projects");
  redirect(projectPath(data.id));
}

export async function updateProjectSettings(
  _prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = projectSettingsSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { projectId, name, clientCode, defaultEstimateH, staleDays, standupTime, timeboxMin, timezone } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .update({
      name,
      client_code: clientCode,
      default_estimate_h: defaultEstimateH,
      stale_days: staleDays,
      standup_time: standupTime,
      timebox_min: timeboxMin,
      timezone,
    })
    .eq("id", projectId)
    .select("id");
  if (error) return dbFailure("updateProjectSettings", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  revalidatePath(projectPath(projectId));
  return { ok: true, message: "Settings saved." };
}

export async function addProjectMember(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = projectMemberSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { projectId, userId, role } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase
    .from("project_members")
    .insert({ project_id: projectId, user_id: userId, project_role: role });
  if (error) {
    if (error.code === "23505") return { ok: false, error: "That person is already a member." };
    return dbFailure("addProjectMember", error);
  }

  revalidatePath(projectPath(projectId));
  return { ok: true, message: "Member added." };
}

export async function updateProjectMemberRole(
  _prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return SIGNED_OUT;
  const parsed = projectMemberSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { projectId, userId, role } = parsed.data;

  if (userId === user.id && role !== "admin") {
    return { ok: false, error: "You cannot remove your own admin role. Ask another admin." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("project_members")
    .update({ project_role: role })
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .select("user_id");
  if (error) return dbFailure("updateProjectMemberRole", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  revalidatePath(projectPath(projectId));
  return { ok: true, message: "Role updated." };
}

export async function removeProjectMember(
  _prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return SIGNED_OUT;
  const parsed = projectMemberKeySchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { projectId, userId } = parsed.data;

  if (userId === user.id) {
    return { ok: false, error: "You cannot remove yourself. Ask another admin." };
  }

  const supabase = await createClient();
  // The member's allocations on this project are removed by the FK cascade (and audited).
  const { data, error } = await supabase
    .from("project_members")
    .delete()
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .select("user_id");
  if (error) return dbFailure("removeProjectMember", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  revalidatePath(projectPath(projectId));
  return { ok: true, message: "Member removed." };
}

export async function createAllocation(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = allocationSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { projectId, userId, percent, fromDate, toDate } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.from("allocations").insert({
    project_id: projectId,
    user_id: userId,
    percent,
    from_date: fromDate,
    to_date: toDate,
  });
  if (error) return dbFailure("createAllocation", error);

  revalidatePath(projectPath(projectId));
  return { ok: true, message: "Allocation added." };
}

export async function updateAllocation(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = allocationUpdateSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { allocationId, projectId, percent, fromDate, toDate } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("allocations")
    .update({ percent, from_date: fromDate, to_date: toDate })
    .eq("id", allocationId)
    .eq("project_id", projectId)
    .select("id");
  if (error) return dbFailure("updateAllocation", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  revalidatePath(projectPath(projectId));
  return { ok: true, message: "Allocation saved." };
}

export async function deleteAllocation(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = allocationKeySchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { allocationId, projectId } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("allocations")
    .delete()
    .eq("id", allocationId)
    .eq("project_id", projectId)
    .select("id");
  if (error) return dbFailure("deleteAllocation", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  revalidatePath(projectPath(projectId));
  return { ok: true, message: "Allocation removed." };
}

export async function addLeave(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = leaveSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { projectId, userId, date, portion } = parsed.data;

  const supabase = await createClient();
  // One row per person per day: re-entering a date changes its portion.
  const { error } = await supabase
    .from("leave")
    .upsert({ user_id: userId, date, portion }, { onConflict: "user_id,date" });
  if (error) return dbFailure("addLeave", error);

  revalidatePath(projectPath(projectId));
  return { ok: true, message: "Leave saved." };
}

export async function removeLeave(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = leaveKeySchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { leaveId, projectId } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase.from("leave").delete().eq("id", leaveId).select("id");
  if (error) return dbFailure("removeLeave", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  revalidatePath(projectPath(projectId));
  return { ok: true, message: "Leave removed." };
}
