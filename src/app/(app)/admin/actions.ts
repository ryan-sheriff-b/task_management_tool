"use server";

// System admin actions (FR-TEAM-01 users and roles). The profiles guard trigger refuses role
// changes from anyone but a system admin, and the change is written to audit_log (NFR-06).

import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { dbFailure, NOT_FOUND_OR_DENIED, SIGNED_OUT, type ActionResult } from "@/lib/actions/result";
import { firstIssue, formFields, globalRoleSchema } from "@/lib/validation/setup";

export async function setGlobalRole(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return SIGNED_OUT;
  const parsed = globalRoleSchema.safeParse(formFields(formData));
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const { userId, role } = parsed.data;

  if (userId === user.id) {
    return { ok: false, error: "You cannot change your own role. Ask another system admin." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .update({ global_role: role })
    .eq("id", userId)
    .select("id");
  if (error) return dbFailure("setGlobalRole", error);
  if (!data?.length) return NOT_FOUND_OR_DENIED;

  revalidatePath("/admin");
  return { ok: true, message: "Role updated." };
}
