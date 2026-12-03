import "server-only";
import { createClient } from "@/lib/supabase/server";
import { DataError } from "@/lib/data/projects";
import type { AttendanceState } from "@/lib/domain/summary";

export type StandupSession = {
  id: string;
  /** The project this standup covers; null = everyone (started by a system admin). */
  projectId: string | null;
  date: string;
  startedAt: string;
  endedAt: string | null;
  attendance: Record<string, AttendanceState>;
  perPersonSecs: Record<string, number>;
  parkingLot: string[];
  summary: string | null;
  createdBy: string | null;
};

type Row = {
  id: string;
  project_id: string | null;
  date: string;
  started_at: string;
  ended_at: string | null;
  attendance: unknown;
  per_person_secs: unknown;
  parking_lot: unknown;
  summary: string | null;
  created_by: string | null;
};

const COLUMNS = "id, project_id, date, started_at, ended_at, attendance, per_person_secs, parking_lot, summary, created_by";

/** Sessions saved before Late existed stored booleans: true → present, false → absent. */
function toAttendance(value: unknown): AttendanceState {
  if (value === "present" || value === "late" || value === "absent") return value;
  return value === false ? "absent" : "present";
}

function toSession(row: Row): StandupSession {
  const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  return {
    id: row.id,
    projectId: row.project_id,
    date: row.date,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    attendance: Object.fromEntries(Object.entries(obj(row.attendance)).map(([k, v]) => [k, toAttendance(v)])),
    perPersonSecs: Object.fromEntries(Object.entries(obj(row.per_person_secs)).map(([k, v]) => [k, Number(v) || 0])),
    parkingLot: Array.isArray(row.parking_lot) ? row.parking_lot.map(String) : [],
    summary: row.summary,
    createdBy: row.created_by,
  };
}

/**
 * Ends sessions past their limit (2 h after start, or the end of their business day; migration
 * 0027). There is no scheduler, so this runs before standups are listed or opened. Housekeeping
 * only: a failure is logged and the page still loads.
 */
export async function closeStaleStandups(): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("close_stale_standups");
  if (error) console.error("[data] close stale standups failed", { code: error.code });
}

/** The session in progress for a project, or for everyone (projectId null), if any (RLS-visible). */
export async function findOpenStandup(projectId: string | null): Promise<string | null> {
  const supabase = await createClient();
  const query = supabase.from("standup_sessions").select("id").is("ended_at", null);
  const { data, error } = await (projectId ? query.eq("project_id", projectId) : query.is("project_id", null))
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error("[data] open standup lookup failed", { code: error.code });
    return null;
  }
  return data?.id ?? null;
}

export async function getStandupSession(sessionId: string): Promise<StandupSession | null> {
  await closeStaleStandups();
  const supabase = await createClient();
  const { data, error } = await supabase.from("standup_sessions").select(COLUMNS).eq("id", sessionId).maybeSingle();
  if (error) {
    console.error("[data] standup session failed", { code: error.code });
    throw new DataError("Could not load the standup.");
  }
  return data ? toSession(data as Row) : null;
}

/** Recent sessions the caller can see (RLS), newest first; optionally one project only. */
export async function listRecentStandups(limit = 8, projectId?: string): Promise<StandupSession[]> {
  await closeStaleStandups();
  const supabase = await createClient();
  let query = supabase.from("standup_sessions").select(COLUMNS);
  if (projectId) query = query.eq("project_id", projectId);
  const { data, error } = await query.order("started_at", { ascending: false }).limit(limit);
  if (error) {
    console.error("[data] standup list failed", { code: error.code });
    throw new DataError("Could not load recent standups.");
  }
  return (data ?? []).map((r) => toSession(r as Row));
}

/** People on a FULL day of leave on `date` (RLS limits rows to people the caller may view). */
export async function listFullDayLeave(userIds: string[], date: string): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("leave")
    .select("user_id, portion")
    .in("user_id", userIds)
    .eq("date", date);
  if (error) {
    console.error("[data] standup leave failed", { code: error.code });
    throw new DataError("Could not load today's leave.");
  }
  return new Set((data ?? []).filter((r) => Number(r.portion) >= 1).map((r) => r.user_id));
}
