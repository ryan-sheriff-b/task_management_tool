import "server-only";
import { cache } from "react";
import { getProfile } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { DataError } from "@/lib/data/projects";

// What the signed-in user may do, for deciding which controls to RENDER. This is UX only:
// Postgres RLS and triggers enforce the same rules (private.can_edit_item / can_manage_item).

export type Viewer = {
  userId: string;
  name: string;
  timezone: string;
  isSysadmin: boolean;
  memberProjectIds: Set<string>;
  adminProjectIds: Set<string>;
  /** People in teams the viewer leads. */
  ledUserIds: Set<string>;
  /** Teams the viewer leads. */
  ledTeamIds: Set<string>;
};

export const getViewer = cache(async (): Promise<Viewer> => {
  const profile = await getProfile();
  const supabase = await createClient();
  const [memberships, leads] = await Promise.all([
    supabase.from("project_members").select("project_id, project_role").eq("user_id", profile.id),
    supabase.from("team_leads").select("team_id").eq("user_id", profile.id),
  ]);
  if (memberships.error || leads.error) {
    console.error("[data] viewer failed", { m: memberships.error?.code, l: leads.error?.code });
    throw new DataError("Could not load your permissions.");
  }
  const ledTeamIds = new Set((leads.data ?? []).map((r) => r.team_id));
  let ledUserIds = new Set<string>();
  if (ledTeamIds.size > 0) {
    const { data, error } = await supabase.from("team_members").select("user_id").in("team_id", [...ledTeamIds]);
    if (error) {
      console.error("[data] viewer team members failed", { code: error.code });
      throw new DataError("Could not load your permissions.");
    }
    ledUserIds = new Set((data ?? []).map((r) => r.user_id));
  }

  return {
    userId: profile.id,
    name: profile.name,
    timezone: profile.timezone,
    isSysadmin: profile.global_role === "system_admin",
    memberProjectIds: new Set((memberships.data ?? []).map((r) => r.project_id)),
    adminProjectIds: new Set((memberships.data ?? []).filter((r) => r.project_role === "admin").map((r) => r.project_id)),
    ledUserIds,
    ledTeamIds,
  };
});

type ItemRef = { projectId: string; assigneeId: string | null };

/** Mirrors private.can_manage_item: reassign, rename, full edit. */
export function canManageItem(viewer: Viewer, item: ItemRef): boolean {
  return (
    viewer.isSysadmin ||
    viewer.adminProjectIds.has(item.projectId) ||
    (viewer.memberProjectIds.has(item.projectId) && item.assigneeId !== null && viewer.ledUserIds.has(item.assigneeId))
  );
}

/** Mirrors private.can_edit_item: stage, hours, due date, comments. */
export function canEditItem(viewer: Viewer, item: ItemRef): boolean {
  return item.assigneeId === viewer.userId || canManageItem(viewer, item);
}
