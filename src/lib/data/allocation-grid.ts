import "server-only";
import { createClient } from "@/lib/supabase/server";
import { DataError } from "@/lib/data/projects";
import type { Viewer } from "@/lib/data/viewer";
import { addDaysIso, type IsoDate } from "@/lib/domain/dates";

// Weekly allocation grid (FR-TEAM-02): people × the projects the viewer administers, for one week.
// Cells show the % in effect on the week's Monday. "Other projects" is the person's total on
// projects the viewer cannot edit or see (masked numbers only, NFR-08).

export type GridProject = { id: string; key: string; name: string };
export type GridPerson = {
  id: string;
  name: string;
  /** Projects (of the grid's columns) the person is a member of: only these cells are editable. */
  memberOf: string[];
  /** % on projects outside the grid's columns for this week. */
  otherPercent: number;
};
export type AllocationGrid = {
  cap: number;
  projects: GridProject[];
  people: GridPerson[];
  /** `${userId}:${projectId}` → % for the week (0 when none). */
  cells: Record<string, number>;
};

function fail(context: string, code: string | undefined): never {
  console.error(`[data] ${context} failed`, { code });
  throw new DataError(`Could not load ${context}.`);
}

const covers = (from: string, to: string | null, day: IsoDate) => from <= day && (to === null || to >= day);

export async function loadAllocationGrid(viewer: Viewer, weekStart: IsoDate): Promise<AllocationGrid> {
  const supabase = await createClient();
  const weekEnd = addDaysIso(weekStart, 6);

  const [settings, projectsRes] = await Promise.all([
    supabase.from("app_settings").select("planned_allocation_cap").eq("id", true).maybeSingle(),
    supabase.from("projects").select("id, key, name").order("key"),
  ]);
  if (settings.error) fail("settings", settings.error.code);
  if (projectsRes.error) fail("projects", projectsRes.error.code);
  const cap = Number(settings.data?.planned_allocation_cap ?? 80);

  // Columns: every project for system admins, otherwise the projects the viewer administers.
  const projects = (projectsRes.data ?? []).filter((p) => viewer.isSysadmin || viewer.adminProjectIds.has(p.id));
  const projectIds = projects.map((p) => p.id);

  // Rows: everyone the viewer may assign (system admins: all profiles; PMs: the directory).
  const peopleRes = viewer.isSysadmin
    ? await supabase.from("profiles").select("id, name").order("name")
    : await supabase.rpc("user_directory");
  if (peopleRes.error) fail("people", peopleRes.error.code);
  const people = (peopleRes.data ?? []).map((p) => ({ id: p.id as string, name: p.name as string }));
  const userIds = people.map((p) => p.id);

  const [membersRes, allocRes, intervalsRes] = await Promise.all([
    projectIds.length
      ? supabase.from("project_members").select("user_id, project_id").in("project_id", projectIds)
      : Promise.resolve({ data: [], error: null }),
    projectIds.length
      ? supabase
          .from("allocations")
          .select("user_id, project_id, percent, from_date, to_date")
          .in("project_id", projectIds)
          .lte("from_date", weekEnd)
          .or(`to_date.is.null,to_date.gte.${weekStart}`)
      : Promise.resolve({ data: [], error: null }),
    userIds.length
      ? supabase.rpc("allocation_intervals", { p_user_ids: userIds })
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (membersRes.error) fail("project members", membersRes.error.code);
  if (allocRes.error) fail("allocations", allocRes.error.code);
  if (intervalsRes.error) fail("allocation totals", intervalsRes.error.code);

  const memberOf = new Map<string, string[]>();
  for (const m of membersRes.data ?? []) {
    memberOf.set(m.user_id, [...(memberOf.get(m.user_id) ?? []), m.project_id]);
  }

  const cells: Record<string, number> = {};
  for (const a of allocRes.data ?? []) {
    if (!covers(a.from_date, a.to_date, weekStart)) continue;
    const key = `${a.user_id}:${a.project_id}`;
    cells[key] = (cells[key] ?? 0) + Number(a.percent);
  }

  // Total on the Monday across ALL projects, minus what the grid's columns already show.
  const totalByUser = new Map<string, number>();
  for (const i of intervalsRes.data ?? []) {
    if (!covers(i.from_date, i.to_date, weekStart)) continue;
    totalByUser.set(i.user_id, (totalByUser.get(i.user_id) ?? 0) + Number(i.percent));
  }

  return {
    cap,
    projects,
    cells,
    people: people.map((p) => {
      const inGrid = projectIds.reduce((sum, pid) => sum + (cells[`${p.id}:${pid}`] ?? 0), 0);
      return {
        id: p.id,
        name: p.name,
        memberOf: memberOf.get(p.id) ?? [],
        otherPercent: Math.max(0, Math.round(((totalByUser.get(p.id) ?? 0) - inGrid) * 100) / 100),
      };
    }),
  };
}
