import "server-only";
import { createClient } from "@/lib/supabase/server";
import { DataError } from "@/lib/data/projects";
import type { ItemStatus } from "@/lib/domain/stages";

// Server-only reads for work items, history, blockers and daily updates. RLS decides visibility:
// the caller sees items of projects they are a member of (system admins see all).

export type WorkItem = {
  id: string;
  key: string;
  projectId: string;
  projectKey: string;
  projectName: string;
  defaultEstimateH: number;
  staleDays: number;
  /** The project is archived (migration 0023): read-only. */
  projectArchived: boolean;
  title: string;
  type: "story" | "bug" | "task" | "support";
  assigneeId: string | null;
  assigneeName: string | null;
  /** Phase 1–7 (Backlog … UAT). */
  stage: number;
  stageSince: string;
  /** Status inside the phase; "done" = completed. */
  status: ItemStatus;
  statusSince: string;
  estimateH: number | null;
  remainingH: number | null;
  dueDate: string | null;
  externalRef: string | null;
  /** Optional long description (migration 0032). */
  description: string | null;
  isBlocked: boolean;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ItemEvent = {
  id: number;
  eventType: string;
  actorId: string | null;
  actorName: string | null;
  at: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  comment: string | null;
};

export type Blocker = {
  id: string;
  workItemId: string;
  itemKey: string;
  itemTitle: string;
  assigneeId: string | null;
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

export type DailyUpdate = {
  id: string;
  userId: string;
  date: string;
  yesterday: string;
  todayItemIds: string[];
  /** Free-text Today note (migration 0038); may mention tasks as @KEY. */
  todayText: string;
  blockersText: string;
  status: "on_track" | "at_risk" | "blocked" | "on_leave";
  updatedAt: string;
};

function fail(context: string, code: string | undefined): never {
  console.error(`[data] ${context} failed`, { code });
  throw new DataError(`Could not load ${context}.`);
}

const ITEM_COLUMNS =
  "id, key, project_id, title, type, assignee_id, stage, stage_since, status, status_since, estimate_h, remaining_h, due_date, " +
  "external_ref, description, is_blocked, closed_at, created_at, updated_at, " +
  "projects!inner(key, name, default_estimate_h, stale_days, archived_at), assignee:profiles!work_items_assignee_id_fkey(name)";

type ItemRowRaw = {
  id: string;
  key: string | null;
  project_id: string;
  title: string;
  type: WorkItem["type"];
  assignee_id: string | null;
  stage: number;
  stage_since: string;
  status: ItemStatus;
  status_since: string;
  estimate_h: number | null;
  remaining_h: number | null;
  due_date: string | null;
  external_ref: string | null;
  description: string | null;
  is_blocked: boolean;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
  projects: { key: string; name: string; default_estimate_h: number; stale_days: number; archived_at: string | null } | null;
  assignee: { name: string } | null;
};

function toItem(row: ItemRowRaw): WorkItem {
  return {
    id: row.id,
    key: row.key ?? "",
    projectId: row.project_id,
    projectKey: row.projects?.key ?? "",
    projectName: row.projects?.name ?? "",
    defaultEstimateH: Number(row.projects?.default_estimate_h ?? 4),
    staleDays: row.projects?.stale_days ?? 3,
    projectArchived: Boolean(row.projects?.archived_at),
    title: row.title,
    type: row.type,
    assigneeId: row.assignee_id,
    assigneeName: row.assignee?.name ?? null,
    stage: row.stage,
    stageSince: row.stage_since,
    status: row.status ?? "todo",
    statusSince: row.status_since ?? row.stage_since,
    estimateH: row.estimate_h === null ? null : Number(row.estimate_h),
    remainingH: row.remaining_h === null ? null : Number(row.remaining_h),
    dueDate: row.due_date,
    externalRef: row.external_ref,
    description: row.description ?? null,
    isBlocked: row.is_blocked,
    closedAt: row.closed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** How many completed tasks the project board loads (most recently completed first). */
export const PROJECT_DONE_LIMIT = 500;

/** All items of a project: every open task, then the PROJECT_DONE_LIMIT most recently completed. */
export async function listProjectItems(projectId: string): Promise<WorkItem[]> {
  const supabase = await createClient();
  const [open, closed] = await Promise.all([
    supabase.from("work_items").select(ITEM_COLUMNS).eq("project_id", projectId).neq("status", "done").order("stage").order("key"),
    supabase
      .from("work_items")
      .select(ITEM_COLUMNS)
      .eq("project_id", projectId)
      .eq("status", "done")
      .order("closed_at", { ascending: false })
      .limit(PROJECT_DONE_LIMIT),
  ]);
  if (open.error) fail("project items", open.error.code);
  if (closed.error) fail("closed items", closed.error.code);
  return [...(open.data ?? []), ...(closed.data ?? [])].map((r) => toItem(r as unknown as ItemRowRaw));
}

/** Open items assigned to a person, limited by RLS to projects the caller can see (FR-BKT-01/05). */
export async function listOpenItemsFor(userId: string): Promise<WorkItem[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("work_items")
    .select(ITEM_COLUMNS)
    .eq("assignee_id", userId)
    .neq("status", "done")
    .is("projects.archived_at", null)
    .order("stage")
    .order("due_date", { ascending: true, nullsFirst: false });
  if (error) fail("bucket", error.code);
  return (data ?? []).map((r) => toItem(r as unknown as ItemRowRaw));
}

/** Open items for several people at once (Team Board, Standup Mode). */
export async function listOpenItemsForUsers(userIds: string[]): Promise<WorkItem[]> {
  if (userIds.length === 0) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("work_items")
    .select(ITEM_COLUMNS)
    .in("assignee_id", userIds)
    .neq("status", "done")
    .is("projects.archived_at", null)
    .order("stage");
  if (error) fail("team items", error.code);
  return (data ?? []).map((r) => toItem(r as unknown as ItemRowRaw));
}

export async function getItem(itemId: string): Promise<WorkItem | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("work_items").select(ITEM_COLUMNS).eq("id", itemId).maybeSingle();
  if (error) fail("item", error.code);
  return data ? toItem(data as unknown as ItemRowRaw) : null;
}

/** History timeline, newest first (FR-HIST-01/02/04). */
export async function listItemEvents(itemId: string): Promise<ItemEvent[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("item_events")
    .select("id, event_type, actor_id, at, before, after, comment, actor:profiles(name)")
    .eq("work_item_id", itemId)
    .order("at", { ascending: false })
    .order("id", { ascending: false })
    .limit(200);
  if (error) fail("item history", error.code);
  return (data ?? []).map((row) => ({
    id: row.id,
    eventType: row.event_type,
    actorId: row.actor_id,
    actorName: (row.actor as { name: string } | null)?.name ?? null,
    at: row.at,
    before: (row.before as Record<string, unknown> | null) ?? null,
    after: (row.after as Record<string, unknown> | null) ?? null,
    comment: row.comment,
  }));
}

const BLOCKER_COLUMNS =
  "id, work_item_id, raised_by, owner_id, category, description, raised_at, resolved_at, note, " +
  "work_items(key, title, assignee_id), raiser:profiles!blockers_raised_by_fkey(name), owner:profiles!blockers_owner_id_fkey(name)";

type BlockerRowRaw = {
  id: string;
  work_item_id: string;
  raised_by: string | null;
  owner_id: string | null;
  category: string;
  description: string;
  raised_at: string;
  resolved_at: string | null;
  note: string | null;
  work_items: { key: string | null; title: string; assignee_id: string | null } | null;
  raiser: { name: string } | null;
  owner: { name: string } | null;
};

function toBlocker(row: BlockerRowRaw): Blocker {
  return {
    id: row.id,
    workItemId: row.work_item_id,
    itemKey: row.work_items?.key ?? "",
    itemTitle: row.work_items?.title ?? "",
    assigneeId: row.work_items?.assignee_id ?? null,
    raisedBy: row.raised_by,
    raisedByName: row.raiser?.name ?? null,
    ownerId: row.owner_id,
    ownerName: row.owner?.name ?? null,
    category: row.category,
    description: row.description,
    raisedAt: row.raised_at,
    resolvedAt: row.resolved_at,
    note: row.note,
  };
}

/** Open blockers on the given items. */
export async function listOpenBlockersForItems(itemIds: string[]): Promise<Blocker[]> {
  if (itemIds.length === 0) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("blockers")
    .select(BLOCKER_COLUMNS)
    .in("work_item_id", itemIds)
    .is("resolved_at", null)
    .order("raised_at");
  if (error) fail("blockers", error.code);
  return (data ?? []).map((r) => toBlocker(r as unknown as BlockerRowRaw));
}

/** All blockers (open and resolved) on one item, newest first. */
export async function listBlockersForItem(itemId: string): Promise<Blocker[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("blockers")
    .select(BLOCKER_COLUMNS)
    .eq("work_item_id", itemId)
    .order("raised_at", { ascending: false });
  if (error) fail("item blockers", error.code);
  return (data ?? []).map((r) => toBlocker(r as unknown as BlockerRowRaw));
}

export async function listDailyUpdates(userIds: string[], date: string): Promise<DailyUpdate[]> {
  if (userIds.length === 0) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("daily_updates")
    .select("id, user_id, date, yesterday, today_item_ids, today_text, blockers_text, status, updated_at")
    .in("user_id", userIds)
    .eq("date", date);
  if (error) fail("daily updates", error.code);
  return (data ?? []).map((row) => ({
    id: row.id,
    userId: row.user_id,
    date: row.date,
    yesterday: row.yesterday,
    todayItemIds: row.today_item_ids ?? [],
    todayText: row.today_text ?? "",
    blockersText: row.blockers_text,
    status: row.status,
    updatedAt: row.updated_at,
  }));
}

/** The person's most recent update before `date` (pre-fills Yesterday, FR-UPD-02 lite). */
export async function getPreviousUpdate(userId: string, date: string): Promise<DailyUpdate | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("daily_updates")
    .select("id, user_id, date, yesterday, today_item_ids, today_text, blockers_text, status, updated_at")
    .eq("user_id", userId)
    .lt("date", date)
    .order("date", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) fail("previous update", error.code);
  if (!data) return null;
  return {
    id: data.id,
    userId: data.user_id,
    date: data.date,
    yesterday: data.yesterday,
    todayItemIds: data.today_item_ids ?? [],
    todayText: data.today_text ?? "",
    blockersText: data.blockers_text,
    status: data.status,
    updatedAt: data.updated_at,
  };
}

export type NonProjectEntry = {
  id: string;
  date: string | null;
  weekday: number | null;
  category: string;
  hours: number;
  /** Required title (migration 0034), e.g. "Client demo". */
  title: string;
  description: string | null;
};

export async function listNonProjectTime(userId: string, fromDate: string): Promise<NonProjectEntry[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("non_project_time")
    .select("id, date, weekday, category, hours, title, description")
    .eq("user_id", userId)
    .or(`weekday.not.is.null,date.gte.${fromDate}`)
    .order("date", { ascending: true, nullsFirst: true });
  if (error) fail("non-project time", error.code);
  return (data ?? []).map((row) => ({
    id: row.id,
    date: row.date,
    weekday: row.weekday,
    category: row.category,
    hours: Number(row.hours),
    title: row.title,
    description: row.description,
  }));
}

/**
 * Display names for profile ids (assignees, blocker owners in history). Only names RLS lets the
 * caller see come back; unknown ids are simply absent from the map.
 */
export async function listProfileNames(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").select("id, name").in("id", unique);
  if (error) fail("names", error.code);
  return new Map((data ?? []).map((row) => [row.id, row.name]));
}

export type StageMove = {
  itemId: string;
  itemKey: string;
  eventType: "stage_changed" | "status_changed" | "closed";
  toStage: number;
  /** Status after the event (status_changed / closed); null for older events. */
  toStatus: string | null;
  at: string;
};

/**
 * The person's own phase moves, starts and completions since `sinceIso` (oldest first), for pre-filling "Yesterday"
 * (FR-UPD-02). RLS limits rows to items the caller can see.
 */
export async function listMyStageMovesSince(userId: string, sinceIso: string): Promise<StageMove[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("item_events")
    .select("work_item_id, event_type, after, at, work_items(key)")
    .eq("actor_id", userId)
    .in("event_type", ["stage_changed", "status_changed", "closed"])
    .gte("at", sinceIso)
    .order("at", { ascending: true })
    .limit(100);
  if (error) fail("recent stage moves", error.code);
  return (data ?? []).map((row) => {
    const after = (row.after as Record<string, unknown> | null) ?? {};
    const item = row.work_items as { key: string | null } | null;
    return {
      itemId: row.work_item_id,
      itemKey: item?.key ?? "",
      eventType: row.event_type as StageMove["eventType"],
      toStage: Number(after.stage ?? 0),
      toStatus: typeof after.status === "string" ? after.status : null,
      at: row.at,
    };
  });
}

/** Key and client code for projects the caller can see (labels such as "PAY · C-014"). */
export async function listProjectLabels(projectIds: string[]): Promise<Map<string, { key: string; clientCode: string }>> {
  const result = new Map<string, { key: string; clientCode: string }>();
  if (projectIds.length === 0) return result;
  const supabase = await createClient();
  const { data, error } = await supabase.from("projects").select("id, key, client_code").in("id", projectIds);
  if (error) fail("project labels", error.code);
  for (const row of data ?? []) result.set(row.id, { key: row.key, clientCode: row.client_code });
  return result;
}

export type MentionableTask = { id: string; key: string; title: string; status: ItemStatus; projectKey: string };

/**
 * Tasks a person can mention in their daily update: open tasks and those completed in the last
 * 14 days, in active projects they can see (RLS), newest first. Their own tasks come first.
 */
export async function listMentionableTasks(userId: string, sinceIso: string): Promise<MentionableTask[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("work_items")
    .select("id, key, title, status, assignee_id, projects!inner(key, archived_at)")
    .is("projects.archived_at", null)
    .or(`status.neq.done,closed_at.gte.${sinceIso}`)
    .order("updated_at", { ascending: false })
    .limit(400);
  if (error) fail("mentionable tasks", error.code);
  return (data ?? [])
    .filter((r) => r.key)
    .sort((a, b) => Number(b.assignee_id === userId) - Number(a.assignee_id === userId))
    .map((r) => ({ id: r.id, key: r.key ?? "", title: r.title, status: r.status, projectKey: r.projects?.key ?? "" }));
}

/** Tasks for mentioned keys that the viewer can see (RLS), by key. Unknown keys are left out. */
export async function resolveTaskKeys(keys: readonly string[]): Promise<Map<string, { id: string; title: string; status: ItemStatus }>> {
  const unique = [...new Set(keys)].slice(0, 300);
  const out = new Map<string, { id: string; title: string; status: ItemStatus }>();
  if (unique.length === 0) return out;
  const supabase = await createClient();
  const { data, error } = await supabase.from("work_items").select("id, key, title, status").in("key", unique);
  if (error) fail("mentioned tasks", error.code);
  for (const r of data ?? []) if (r.key) out.set(r.key, { id: r.id, title: r.title, status: r.status });
  return out;
}
