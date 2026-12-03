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
  /** Projects the viewer administers (the viewer is "lead" of these projects' members). */
  adminProjectIds: Set<string>;
};

export const getViewer = cache(async (): Promise<Viewer> => {
  const profile = await getProfile();
  const supabase = await createClient();
  const memberships = await supabase
    .from("project_members")
    .select("project_id, project_role")
    .eq("user_id", profile.id);
  if (memberships.error) {
    console.error("[data] viewer failed", { code: memberships.error.code });
    throw new DataError("Could not load your permissions.");
  }

  return {
    userId: profile.id,
    name: profile.name,
    timezone: profile.timezone,
    isSysadmin: profile.global_role === "system_admin",
    memberProjectIds: new Set((memberships.data ?? []).map((r) => r.project_id)),
    adminProjectIds: new Set((memberships.data ?? []).filter((r) => r.project_role === "admin").map((r) => r.project_id)),
  };
});

type ItemRef = { projectId: string; assigneeId: string | null; /** Archived project (0023): nobody edits. */ projectArchived?: boolean };

/** Mirrors private.can_manage_item: reassign, rename, full edit. */
export function canManageItem(viewer: Viewer, item: ItemRef): boolean {
  // "Lead" = project admin (migration 0011), so this is sysadmin or admin of the item's project.
  // Tasks of an archived project are frozen for everyone (migration 0023).
  if (item.projectArchived) return false;
  return viewer.isSysadmin || viewer.adminProjectIds.has(item.projectId);
}

/** Mirrors private.can_edit_item: phase, status, hours, due date, comments. */
export function canEditItem(viewer: Viewer, item: ItemRef): boolean {
  if (item.projectArchived) return false;
  return item.assigneeId === viewer.userId || canManageItem(viewer, item);
}

/**
 * Mirrors private.can_manage_blocker (migration 0029): who may resolve a blocker – the person who
 * raised it, its owner, the task's assignee, a Lead of the task's project or a system admin.
 * Resolving stays possible on archived projects (0023), so the archive flag is not checked here.
 */
export function canResolveBlocker(
  viewer: Viewer,
  item: { projectId: string; assigneeId: string | null },
  blocker: { raisedBy: string | null; ownerId: string | null },
): boolean {
  return (
    blocker.raisedBy === viewer.userId ||
    blocker.ownerId === viewer.userId ||
    item.assigneeId === viewer.userId ||
    viewer.isSysadmin ||
    viewer.adminProjectIds.has(item.projectId)
  );
}

