"use server";

// Project setup actions (FR-TEAM-02, FR-TEAM-03, FR-SDLC-05 settings). Every action validates
// input with zod and calls Supabase with the user's session, so RLS and triggers decide.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getProfile, getSessionUser } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { dbFailure, NOT_FOUND_OR_DENIED, SIGNED_OUT, type ActionResult } from "@/lib/actions/result";
import {
  createProjectSchema,
  firstIssue,
  formFields,
  projectMemberKeySchema,
  projectArchiveSchema,
  projectMemberSchema,
  projectSettingsSchema,
} from "@/lib/validation/setup";

function projectPath(projectId: string) {
  return `/projects/${projectId}`;
}

/** Friendly messages for the unique project fields (key, Rocketlane project ID). */
function duplicateMessage(error: { code?: string; message?: string }): ActionResult | null {
  if (error.code !== "23505") return null;
  const text = error.message ?? "";
  if (text.includes("rocketlane_project_id")) {
    return { ok: false, error: "Another project already uses that RL Project ID." };
  }
  if (text.includes("projects_key")) return { ok: false, error: "Another project already uses that key." };
  return null;
}

export async function createProject(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = createProjectSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .insert({
      key: parsed.data.key,
      name: parsed.data.name,
      description: parsed.data.description,
      rocketlane_project_id: parsed.data.rocketlaneProjectId,
    })
    .select("id")
    .single();
  if (error) return duplicateMessage(error) ?? dbFailure("createProject", error);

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
  const { projectId, name, defaultEstimateH, staleDays, description, rocketlaneProjectId } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .update({
      name,
      default_estimate_h: defaultEstimateH,
      stale_days: staleDays,
      description,
      rocketlane_project_id: rocketlaneProjectId,
    })
    .eq("id", projectId)
    .select("id");
  if (error) return duplicateMessage(error) ?? dbFailure("updateProjectSettings", error);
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

  // Project admins cannot demote themselves (they would lose access to manage the project);
  // system admins keep full rights anyway, so they may set their own project role.
  if (userId === user.id && role !== "admin" && (await getProfile()).global_role !== "system_admin") {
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

  if (userId === user.id && (await getProfile()).global_role !== "system_admin") {
    return { ok: false, error: "You cannot remove yourself. Ask another admin." };
  }

  const supabase = await createClient();
  // Their open tasks here are unassigned by the database when the membership goes (migration 0022);
  // count them first so the message can say how many.
  const { count: openTasks, error: countError } = await supabase
    .from("work_items")
    .select("id", { count: "exact", head: true })
    .eq("project_id", projectId)
    .eq("assignee_id", userId)
    .neq("status", "done");
  if (countError) return dbFailure("removeProjectMember.countOpenTasks", countError);

  const { data, error } = await supabase
    .from("project_members")
    .delete()
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .select("user_id");
  if (error) return dbFailure("removeProjectMember", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  // Unassigned tasks change boards, buckets and availability everywhere.
  revalidatePath("/", "layout");
  const n = openTasks ?? 0;
  return {
    ok: true,
    message:
      n === 0
        ? "Member removed."
        : `Member removed. ${n} open task${n === 1 ? " is" : "s are"} now unassigned.`,
  };
}

/**
 * Archive or restore a project (migration 0023; system admins only – RLS + guard trigger decide).
 * Archived: tasks, members and settings are frozen and its open tasks stop counting toward load;
 * history and completed work stay. Audited by trigger.
 */
export async function setProjectArchived(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return SIGNED_OUT;
  const parsed = projectArchiveSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { projectId, action } = parsed.data;

  if ((await getProfile()).global_role !== "system_admin") {
    return { ok: false, error: "Only system admins can archive or restore a project." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .update({ archived_at: action === "archive" ? new Date().toISOString() : null })
    .eq("id", projectId)
    .select("id");
  if (error) return dbFailure("setProjectArchived", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  // Boards, buckets and availability change everywhere.
  revalidatePath("/", "layout");
  return {
    ok: true,
    message: action === "archive" ? "Project archived. It is now read-only." : "Project restored.",
  };
}

