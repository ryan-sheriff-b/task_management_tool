import "server-only";
import { createClient } from "@/lib/supabase/server";
import { DataError } from "@/lib/data/projects";

// Server-only reads for the team setup screens. RLS limits rows to teams the caller belongs to
// or leads (system admins see every team).

export type TeamSummary = { id: string; name: string; standupTime: string; timeboxMin: number; timezone: string };
export type TeamPerson = { userId: string; name: string; email: string };
export type TeamMemberRow = TeamPerson & { leadId: string | null };

function fail(context: string, code: string | undefined): never {
  console.error(`[data] ${context} failed`, { code });
  throw new DataError(`Could not load ${context}.`);
}

function toSummary(row: {
  id: string;
  name: string;
  standup_time: string;
  timebox_min: number;
  timezone: string;
}): TeamSummary {
  return {
    id: row.id,
    name: row.name,
    // Postgres `time` comes back as HH:MM:SS; the form uses HH:MM.
    standupTime: row.standup_time.slice(0, 5),
    timeboxMin: row.timebox_min,
    timezone: row.timezone,
  };
}

export async function listTeams(): Promise<TeamSummary[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("teams")
    .select("id, name, standup_time, timebox_min, timezone")
    .order("name");
  if (error) fail("teams", error.code);
  return (data ?? []).map(toSummary);
}

export async function getTeam(teamId: string): Promise<TeamSummary | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("teams")
    .select("id, name, standup_time, timebox_min, timezone")
    .eq("id", teamId)
    .maybeSingle();
  if (error) fail("team", error.code);
  return data ? toSummary(data) : null;
}

export async function listTeamLeads(teamId: string): Promise<TeamPerson[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("team_leads")
    .select("user_id, profiles(name, email)")
    .eq("team_id", teamId);
  if (error) fail("team leads", error.code);
  return (data ?? [])
    .map((row) => ({ userId: row.user_id, name: row.profiles?.name ?? "Unknown", email: row.profiles?.email ?? "" }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function listTeamMembers(teamId: string): Promise<TeamMemberRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("team_members")
    .select("user_id, lead_id, profiles!team_members_user_id_fkey(name, email)")
    .eq("team_id", teamId);
  if (error) fail("team members", error.code);
  return (data ?? [])
    .map((row) => ({
      userId: row.user_id,
      leadId: row.lead_id,
      name: row.profiles?.name ?? "Unknown",
      email: row.profiles?.email ?? "",
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
