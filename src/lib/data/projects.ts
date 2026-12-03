import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

// Server-only reads for the project screen (S4). Every query runs with the user's JWT, so RLS
// decides what comes back. Errors are logged with context and surfaced as a DataError.

export class DataError extends Error {}

export type ProjectDetail = {
  id: string;
  key: string;
  name: string;
  clientCode: string;
  defaultEstimateH: number;
  staleDays: number;
  /** Standup settings (migration 0011): "HH:MM", minutes, IANA time zone. */
  standupTime: string;
  timeboxMin: number;
  timezone: string;
  /** Set when the project is archived (migration 0023): read-only. */
  archivedAt: string | null;
  /** Optional description (migration 0032). */
  description: string | null;
  /** Optional Rocketlane project ID (migration 0036). */
  rocketlaneProjectId: string | null;
};

export type ProjectMember = {
  userId: string;
  name: string;
  email: string;
  role: "admin" | "member";
  hoursPerDay: number;
};

export type LeaveRow = { id: string; userId: string; date: string; portion: number };

function fail(context: string, code: string | undefined): never {
  console.error(`[data] ${context} failed`, { code });
  throw new DataError(`Could not load ${context}.`);
}

/** The project, or null when RLS hides it (not a member). */
export const getProject = cache(async (projectId: string): Promise<ProjectDetail | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .select("id, key, name, client_code, default_estimate_h, stale_days, standup_time, timebox_min, timezone, archived_at, description, rocketlane_project_id")
    .eq("id", projectId)
    .maybeSingle();
  if (error) fail("project", error.code);
  if (!data) return null;
  return {
    id: data.id,
    key: data.key,
    name: data.name,
    clientCode: data.client_code,
    defaultEstimateH: Number(data.default_estimate_h),
    staleDays: data.stale_days,
    standupTime: String(data.standup_time).slice(0, 5),
    timeboxMin: data.timebox_min,
    timezone: data.timezone,
    archivedAt: data.archived_at,
    description: data.description,
    rocketlaneProjectId: data.rocketlane_project_id,
  };
});

export async function listProjectMembers(projectId: string): Promise<ProjectMember[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("project_members")
    .select("user_id, project_role, profiles(name, email, hours_per_day)")
    .eq("project_id", projectId);
  if (error) fail("project members", error.code);

  return (data ?? [])
    .map((row) => ({
      userId: row.user_id,
      role: row.project_role,
      name: row.profiles?.name ?? "Unknown",
      email: row.profiles?.email ?? "",
      hoursPerDay: Number(row.profiles?.hours_per_day ?? 9),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Open tasks per assignee in one project (status ≠ done). Used to warn before removing a member:
 * their open tasks here are unassigned when the membership goes (migration 0022).
 */
export async function openTaskCountsByAssignee(projectId: string): Promise<Map<string, number>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("work_items")
    .select("assignee_id")
    .eq("project_id", projectId)
    .neq("status", "done")
    .not("assignee_id", "is", null);
  if (error) fail("open tasks by member", error.code);

  const counts = new Map<string, number>();
  for (const row of data ?? []) {
    if (row.assignee_id) counts.set(row.assignee_id, (counts.get(row.assignee_id) ?? 0) + 1);
  }
  return counts;
}

/** Leave on or after `fromDate` for the given people (RLS limits it to people the caller may view). */
export async function listUpcomingLeave(userIds: string[], fromDate: string): Promise<LeaveRow[]> {
  if (userIds.length === 0) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("leave")
    .select("id, user_id, date, portion")
    .in("user_id", userIds)
    .gte("date", fromDate)
    .order("date")
    .limit(200);
  if (error) fail("leave", error.code);
  return (data ?? []).map((row) => ({
    id: row.id,
    userId: row.user_id,
    date: row.date,
    portion: Number(row.portion),
  }));
}

/** The company directory for member pickers. Empty unless the caller assigns people (RLS-checked RPC). */
export async function listDirectory(): Promise<{ id: string; name: string; email: string }[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("user_directory");
  if (error) fail("user directory", error.code);
  return data ?? [];
}
