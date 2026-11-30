import "server-only";
import { createClient } from "@/lib/supabase/server";

export type MyTeam = { name: string; standupTime: string; timezone: string };

/**
 * The first team the user belongs to (as member, else as lead), for the "Standup at 10:00"
 * line on My Day. Missing or unreadable → null; the line is simply left out.
 */
export async function getMyTeam(userId: string): Promise<MyTeam | null> {
  const supabase = await createClient();
  const [asMember, asLead] = await Promise.all([
    supabase.from("team_members").select("teams(name, standup_time, timezone)").eq("user_id", userId).limit(1),
    supabase.from("team_leads").select("teams(name, standup_time, timezone)").eq("user_id", userId).limit(1),
  ]);
  if (asMember.error || asLead.error) {
    console.error("[my-day] team lookup failed", { m: asMember.error?.code, l: asLead.error?.code });
    return null;
  }
  const team = asMember.data?.[0]?.teams ?? asLead.data?.[0]?.teams ?? null;
  if (!team) return null;
  return { name: team.name, standupTime: team.standup_time.slice(0, 5), timezone: team.timezone };
}
