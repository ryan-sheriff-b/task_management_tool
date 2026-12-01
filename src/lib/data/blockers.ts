import "server-only";
import { createClient } from "@/lib/supabase/server";
import { DataError } from "@/lib/data/projects";
import { listProfileNames } from "@/lib/data/items";

// Global blockers overview (FR-BLK-02): every blocker the caller may see, across all projects. RLS limits rows to items in projects the caller is a member of (system admins: all).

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
 * Adds assignee names.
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
  const names = await listProfileNames(assigneeIds);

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
