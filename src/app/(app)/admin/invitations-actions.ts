"use server";

// Invite people by email (migrations 0008 and 0011). The RPCs decide who may invite whom; this
// file validates the input, calls the RPC with the user's session and maps the outcome to text.
// Used by the admin page (any projects or none, and role) and the project screen (one project).

import { getShareableOrigin } from "@/lib/site-url";
import { revalidatePath } from "next/cache";
import { getProfile, getSessionUser } from "@/lib/auth/guards";
import { dbFailure, type ActionResult } from "@/lib/actions/result";
import { inviteUrl, type InviteOutcome } from "@/lib/domain/invitations";
import { createClient } from "@/lib/supabase/server";
import { createInvitationSchema } from "@/lib/validation/invitations";
import { firstIssue, formFields, idSchema } from "@/lib/validation/setup";

export type InviteActionResult = { ok: true; invite: InviteOutcome } | { ok: false; error: string } | null;

const SIGNED_OUT_ERROR = "Your session has ended. Sign in again.";

// Messages our own SQL raises on purpose. Only these reach the browser; everything else is generic.
const SAFE_DB_MESSAGES = new Set([
  "You must be signed in to invite people.",
  "Enter a valid email address.",
  "Use 120 characters or fewer for the name.",
  "Choose at least one project.",
  "Each project needs a project_id and a project_role of admin or member.",
  "You do not have permission to invite to one of these projects.",
  "Only system administrators can grant the system admin role.",
  "Only system administrators can invite addresses outside the company domain.",
  "Projects must be a list.",
  "One of the selected projects no longer exists.",
  "That invitation was not found, or you do not have permission to revoke it.",
  "Only pending invitations can be revoked.",
  "You must be signed in to re-send an invitation.",
  "That invitation was not found, or you do not have permission to re-send it.",
  "Only pending or expired invitations can be re-sent.",
  "Only system administrators can invite people.",
]);

type DbError = { code?: string; message?: string } | null;

/** Maps an invitation RPC error to a safe message. Logs the code, never the raw text. */
function invitationFailure(context: string, error: DbError): { ok: false; error: string } {
  if (error?.code === "23505") {
    return { ok: false, error: "An invitation for this email is already pending." };
  }
  const message = error?.message ?? "";
  if (SAFE_DB_MESSAGES.has(message)) {
    return { ok: false, error: message };
  }
  const generic = dbFailure(context, error);
  return generic && !generic.ok ? generic : { ok: false, error: "Something went wrong. Please try again." };
}

export async function createInvitation(
  _previous: InviteActionResult,
  formData: FormData,
): Promise<InviteActionResult> {
  if (!(await getSessionUser())) return { ok: false, error: SIGNED_OUT_ERROR };
  // Only system admins invite (migration 0027 enforces it in the database too).
  if ((await getProfile()).global_role !== "system_admin") {
    return { ok: false, error: "Only system administrators can invite people." };
  }

  const fields = formFields(formData);
  const projectIds = formData.getAll("projectId").filter((value): value is string => typeof value === "string");

  const parsed = createInvitationSchema.safeParse({
    email: fields.email,
    name: fields.name,
    globalRole: fields.globalRole,
    projects: projectIds.map((projectId) => ({
      projectId,
      role: fields[`projectRole-${projectId}`] ?? "member",
    })),
  });
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const input = parsed.data;

  const supabase = await createClient();
  const { data: invitationId, error } = await supabase.rpc("create_invitation", {
    p_email: input.email,
    p_name: input.name ?? "",
    p_global_role: input.globalRole,
    // Empty for "no project yet" (system admins only; the RPC refuses it for project admins).
    p_projects: input.projects.map((p) => ({ project_id: p.projectId, project_role: p.role })),
  });
  if (error || !invitationId) return invitationFailure("createInvitation", error);

  // The inviter can read their own invitation, so this gives the expiry and whether it applied at once.
  const { data: row, error: readError } = await supabase
    .from("invitations")
    .select("expires_at, accepted_at")
    .eq("id", invitationId)
    .maybeSingle();
  if (readError || !row) {
    console.error("[invitations] created invitation could not be read", { code: readError?.code });
    return { ok: false, error: "The invitation was saved, but its link could not be loaded. Refresh to find it." };
  }

  revalidatePath("/admin");
  for (const projectId of projectIds) revalidatePath(`/projects/${projectId}`);

  return {
    ok: true,
    invite: {
      id: invitationId,
      email: input.email,
      name: input.name,
      url: inviteUrl(await getShareableOrigin(), invitationId),
      expiresAt: row.expires_at,
      applied: row.accepted_at !== null,
    },
  };
}

export async function revokeInvitation(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return { ok: false, error: SIGNED_OUT_ERROR };
  const parsed = idSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase.rpc("revoke_invitation", { p_id: parsed.data.id });
  if (error) return invitationFailure("revokeInvitation", error);

  revalidatePath("/admin");
  return { ok: true, message: "Invitation revoked." };
}

/**
 * Re-send an invitation (migration 0025): renews its link for another 14 days. The app does not
 * email invitations, so the table then offers Copy link and Email again. Pending or expired only;
 * the inviter or a system admin (the RPC checks).
 */
export async function resendInvitation(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getSessionUser())) return { ok: false, error: SIGNED_OUT_ERROR };
  const parsed = idSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase.rpc("resend_invitation", { p_id: parsed.data.id });
  if (error) return invitationFailure("resendInvitation", error);

  revalidatePath("/admin");
  revalidatePath("/board");
  return { ok: true, message: "Invitation renewed for 14 days. Copy the link or email it again." };
}

