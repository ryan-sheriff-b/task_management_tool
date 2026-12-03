import "server-only";
import { createClient } from "@/lib/supabase/server";
import { DataError } from "@/lib/data/projects";
import { getHolidaySet } from "@/lib/data/holidays";
import { addDaysIso, type IsoDate } from "@/lib/domain/dates";
import {
  buildTimesheet,
  leaveEntries,
  nonProjectEntries,
  type Timesheet,
  type TimesheetEntry,
} from "@/lib/domain/timesheet";

// Read-only weekly timesheet for one person (Timesheet tab). Everything is read with the viewer's
// session, so RLS decides: the person must be visible (availability_inputs checks can_view_user),
// and tasks in projects the viewer is not on show only the client code (NFR-08).

const CATEGORY_LABEL: Record<string, string> = {
  training: "Training",
  pre_sales: "Pre-sales",
  internal_meeting: "Internal meeting",
  interview: "Interview",
  other: "Other",
};

function fail(context: string, code: string | undefined): never {
  console.error(`[data] timesheet ${context} failed`, { code });
  throw new DataError("Could not load the timesheet.");
}

/** The timesheet for `userId` in the week starting `monday`, or null when the viewer may not see them. */
export async function getTimesheet(userId: string, monday: IsoDate): Promise<Timesheet | null> {
  const sunday = addDaysIso(monday, 6);
  const supabase = await createClient();

  const [rpc, np, leave, holidays] = await Promise.all([
    supabase.rpc("availability_inputs", { p_user_ids: [userId], p_from: monday, p_to: sunday }),
    supabase
      .from("non_project_time")
      .select("title, category, date, weekday, hours")
      .eq("user_id", userId)
      .or(`weekday.not.is.null,and(date.gte.${monday},date.lte.${sunday})`),
    supabase.from("leave").select("date, portion").eq("user_id", userId).gte("date", monday).lte("date", sunday),
    getHolidaySet(),
  ]);
  if (rpc.error) fail("availability", rpc.error.code);
  if (np.error) fail("non-project time", np.error.code);
  if (leave.error) fail("leave", leave.error.code);

  const row = (rpc.data ?? [])[0];
  if (!row) return null;
  const data = (row.data ?? {}) as { hours_per_day?: number; items?: Record<string, unknown>[] };

  // Completed work in this week (status done, work_date set by migration 0035).
  const done = (data.items ?? []).filter((i) => i.status === "done" && typeof i.work_date === "string");
  const visibleIds = done.map((i) => i.id).filter((id): id is string => typeof id === "string");
  const titles = new Map<string, { key: string; title: string; projectKey: string; projectName: string }>();
  if (visibleIds.length > 0) {
    const { data: rows, error } = await supabase
      .from("work_items")
      .select("id, key, title, projects(key, name)")
      .in("id", visibleIds);
    if (error) fail("tasks", error.code);
    for (const t of rows ?? []) {
      titles.set(t.id, { key: t.key ?? "", title: t.title, projectKey: t.projects?.key ?? "", projectName: t.projects?.name ?? "" });
    }
  }

  const entries: TimesheetEntry[] = done.map((i) => {
    const hours = Number(i.estimate_h ?? i.default_estimate_h ?? 4);
    const t = typeof i.id === "string" ? titles.get(i.id) : undefined;
    return t
      ? {
          kind: "task",
          projectLabel: `${t.projectKey} · ${t.projectName}`,
          work: t.title,
          itemKey: t.key,
          detail: i.estimate_h == null ? "No estimate: project default" : undefined,
          itemId: i.id as string,
          date: i.work_date as IsoDate,
          hours,
        }
      : {
          kind: "task",
          projectLabel: `Client ${String(i.label ?? "")}`,
          work: "Work in a project you are not on",
          date: i.work_date as IsoDate,
          hours,
        };
  });

  entries.push(
    ...nonProjectEntries(
      (np.data ?? []).map((n) => ({ ...n, hours: Number(n.hours) })),
      monday,
      holidays,
      (c) => CATEGORY_LABEL[c] ?? c,
    ),
    ...leaveEntries(
      (leave.data ?? []).map((l) => ({ date: l.date, portion: Number(l.portion) })),
      Number(data.hours_per_day ?? 9),
    ),
  );

  return buildTimesheet(entries, monday);
}
