import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { findOverAllocations, type OverAllocation } from "@/lib/domain/allocation";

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
};

export type ProjectMember = {
  userId: string;
  name: string;
  email: string;
  role: "admin" | "member";
  hoursPerDay: number;
};

export type AllocationRow = {
  id: string;
  userId: string;
  percent: number;
  fromDate: string;
  toDate: string | null;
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
    .select("id, key, name, client_code, default_estimate_h, stale_days, standup_time, timebox_min, timezone")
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
      hoursPerDay: Number(row.profiles?.hours_per_day ?? 8),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function listProjectAllocations(projectId: string): Promise<AllocationRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("allocations")
    .select("id, user_id, percent, from_date, to_date")
    .eq("project_id", projectId)
    .order("from_date");
  if (error) fail("allocations", error.code);
  return (data ?? []).map((row) => ({
    id: row.id,
    userId: row.user_id,
    percent: Number(row.percent),
    fromDate: row.from_date,
    toDate: row.to_date,
  }));
}

/**
 * Over-allocation per person across ALL their projects (FR-TEAM-02). The RPC returns only
 * percent and dates for projects the caller is not in, never the project itself (NFR-08).
 */
export async function overAllocationsByUser(userIds: string[]): Promise<Map<string, OverAllocation[]>> {
  const result = new Map<string, OverAllocation[]>();
  if (userIds.length === 0) return result;

  const supabase = await createClient();
  const [{ data, error }, settings] = await Promise.all([
    supabase.rpc("allocation_intervals", { p_user_ids: userIds }),
    supabase.from("app_settings").select("planned_allocation_cap").eq("id", true).maybeSingle(),
  ]);
  // Flag above the planned limit (default 80%), the same rule the database enforces.
  const limit = Number(settings.data?.planned_allocation_cap ?? 80);
  if (error) fail("allocation totals", error.code);

  const byUser = new Map<string, { percent: number; fromDate: string; toDate: string | null }[]>();
  for (const row of data ?? []) {
    const list = byUser.get(row.user_id) ?? [];
    list.push({ percent: Number(row.percent), fromDate: row.from_date, toDate: row.to_date });
    byUser.set(row.user_id, list);
  }
  for (const [userId, intervals] of byUser) {
    const over = findOverAllocations(intervals, limit);
    if (over.length > 0) result.set(userId, over);
  }
  return result;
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
