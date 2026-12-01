import "server-only";
import { createClient } from "@/lib/supabase/server";
import { DataError } from "@/lib/data/projects";
import { listProfileNames } from "@/lib/data/items";

// Global blockers overview (FR-BLK-02): every blocker the caller may see, across all teams and
// projects. RLS limits rows to items in projects the caller is a member of (system admins: all).

export type BlockerRow = {
  id: string;
  workItemId: string;
  itemKey: string;
  itemTitle: string;
  itemStage: number;
  projectId: string;
  projectKey: string;
  projectName: string;
  assigneeId: string | null;
  assigneeName: string | null;
  /** Teams the assignee belongs to (only teams visible to the caller). */
  teams: { id: string; name: string }[];
  raisedBy: string | null;
  raisedByName: string | null;
  ownerId: string | null;
  ownerName: string | null;
  category: string;
  description: string;
  raisedAt: string;
  resolvedAt: string | null;
  note: string | null;
};

type Raw = {
  id: string;
  work_item_id: string;
  raised_by: string | null;
  owner_id: string | null;
  category: string;
  description: string;
  raised_at: string;
  resolved_at: string | null;
  note: string | null;
  work_items: {
    key: string | null;
    title: string;
    stage: number;
    assignee_id: string | null;
    project_id: string;
    projects: { key: string; name: string } | null;
  } | null;
  raiser: { name: string } | null;
  owner: { name: string } | null;
};

const COLUMNS =
  "id, work_item_id, raised_by, owner_id, category, description, raised_at, resolved_at, note, " +
  "work_items(key, title, stage, assignee_id, project_id, projects(key, name)), " +
  "raiser:profiles!blockers_raised_by_fkey(name), owner:profiles!blockers_owner_id_fkey(name)";

const LIMIT = 500;

function fail(context: string, code: string | undefined): never {
  console.error(`[data] ${context} failed`, { code });
  throw new DataError(`Could not load ${context}.`);
}

/**
 * Open blockers (oldest first), or blockers resolved since `resolvedSinceIso` (newest first).
 * Adds assignee names and the assignee's teams.
 */
export async function listAllBlockers(options: { resolvedSinceIso?: string } = {}): Promise<BlockerRow[]> {
  const supabase = await createClient();
  const query = supabase.from("blockers").select(COLUMNS).limit(LIMIT);
  const { data, error } = options.resolvedSinceIso
    ? await query.gte("resolved_at", options.resolvedSinceIso).order("resolved_at", { ascending: false })
    : await query.is("resolved_at", null).order("raised_at", { ascending: true });
  if (error) fail("blockers", error.code);
  const rows = (data ?? []) as unknown as Raw[];

  const assigneeIds = [...new Set(rows.map((r) => r.work_items?.assignee_id).filter((v): v is string => Boolean(v)))];
  const [names, teamsByUser] = await Promise.all([listProfileNames(assigneeIds), teamsOf(assigneeIds)]);

  return rows.map((r) => {
    const assigneeId = r.work_items?.assignee_id ?? null;
    return {
      id: r.id,
      workItemId: r.work_item_id,
      itemKey: r.work_items?.key ?? "",
      itemTitle: r.work_items?.title ?? "",
      itemStage: r.work_items?.stage ?? 0,
      projectId: r.work_items?.project_id ?? "",
      projectKey: r.work_items?.projects?.key ?? "",
      projectName: r.work_items?.projects?.name ?? "",
      assigneeId,
      assigneeName: assigneeId ? (names.get(assigneeId) ?? null) : null,
      teams: assigneeId ? (teamsByUser.get(assigneeId) ?? []) : [],
      raisedBy: r.raised_by,
      raisedByName: r.raiser?.name ?? null,
      ownerId: r.owner_id,
      ownerName: r.owner?.name ?? null,
      category: r.category,
      description: r.description,
      raisedAt: r.raised_at,
      resolvedAt: r.resolved_at,
      note: r.note,
    };
  });
}

async function teamsOf(userIds: string[]): Promise<Map<string, { id: string; name: string }[]>> {
  const result = new Map<string, { id: string; name: string }[]>();
  if (userIds.length === 0) return result;
  const supabase = await createClient();
  const { data, error } = await supabase.from("team_members").select("user_id, team_id, teams(name)").in("user_id", userIds);
  if (error) fail("teams", error.code);
  for (const row of data ?? []) {
    const name = (row.teams as { name: string } | null)?.name;
    if (!name) continue;
    const list = result.get(row.user_id) ?? [];
    list.push({ id: row.team_id, name });
    result.set(row.user_id, list);
  }
  return result;
}
