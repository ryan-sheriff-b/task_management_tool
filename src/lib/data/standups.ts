import "server-only";
import { createClient } from "@/lib/supabase/server";
import { DataError } from "@/lib/data/projects";

export type StandupSession = {
  id: string;
  teamId: string;
  leadId: string | null;
  date: string;
  startedAt: string;
  endedAt: string | null;
  attendance: Record<string, boolean>;
  perPersonSecs: Record<string, number>;
  parkingLot: string[];
  summary: string | null;
  createdBy: string | null;
};

type Row = {
  id: string;
  team_id: string;
  lead_id: string | null;
  date: string;
  started_at: string;
  ended_at: string | null;
  attendance: unknown;
  per_person_secs: unknown;
  parking_lot: unknown;
  summary: string | null;
  created_by: string | null;
};

const COLUMNS = "id, team_id, lead_id, date, started_at, ended_at, attendance, per_person_secs, parking_lot, summary, created_by";

function toSession(row: Row): StandupSession {
  const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  return {
    id: row.id,
    teamId: row.team_id,
    leadId: row.lead_id,
    date: row.date,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    attendance: Object.fromEntries(Object.entries(obj(row.attendance)).map(([k, v]) => [k, v === true])),
    perPersonSecs: Object.fromEntries(Object.entries(obj(row.per_person_secs)).map(([k, v]) => [k, Number(v) || 0])),
    parkingLot: Array.isArray(row.parking_lot) ? row.parking_lot.map(String) : [],
    summary: row.summary,
    createdBy: row.created_by,
  };
}

export async function getStandupSession(sessionId: string): Promise<StandupSession | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("standup_sessions").select(COLUMNS).eq("id", sessionId).maybeSingle();
  if (error) {
    console.error("[data] standup session failed", { code: error.code });
    throw new DataError("Could not load the standup.");
  }
  return data ? toSession(data as Row) : null;
}

export async function listRecentStandups(teamId: string, limit = 10): Promise<StandupSession[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("standup_sessions")
    .select(COLUMNS)
    .eq("team_id", teamId)
    .order("started_at", { ascending: false })
    .limit(limit);
  if (error) {
    console.error("[data] standup list failed", { code: error.code });
    throw new DataError("Could not load recent standups.");
  }
  return (data ?? []).map((r) => toSession(r as Row));
}
