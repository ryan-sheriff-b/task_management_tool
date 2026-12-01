import "server-only";
import { createClient } from "@/lib/supabase/server";

export type MyStandup = { projectKey: string; standupTime: string; timezone: string };

/**
 * Standup settings of the user's first project (by name), for the "Standup at 10:00" line on
 * My Day. No project or unreadable → null; the line is simply left out.
 */
export async function getMyStandup(userId: string): Promise<MyStandup | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("project_members")
    .select("projects(key, name, standup_time, timezone)")
    .eq("user_id", userId);
  if (error) {
    console.error("[my-day] project standup lookup failed", { code: error.code });
    return null;
  }
  const projects = (data ?? [])
    .map((r) => r.projects as { key: string; name: string; standup_time: string; timezone: string } | null)
    .filter((p): p is { key: string; name: string; standup_time: string; timezone: string } => p !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
  const first = projects[0];
  if (!first) return null;
  return { projectKey: first.key, standupTime: first.standup_time.slice(0, 5), timezone: first.timezone };
}
