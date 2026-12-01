import { forbidden } from "next/navigation";
import { format, parseISO } from "date-fns";
import { AutoSubmitSelect } from "@/components/auto-submit-select";
import { EmptyState } from "@/components/dash/empty-state";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";
import { Button } from "@/components/ui/button";
import { loadAllocationGrid, type AllocationGrid as GridData } from "@/lib/data/allocation-grid";
import { DataError } from "@/lib/data/projects";
import { getViewer } from "@/lib/data/viewer";
import { addDaysIso, isIsoDate, todayIn } from "@/lib/domain/dates";
import { workWeekOf } from "@/lib/domain/working-days";
import { saveWeekAllocations } from "./actions";
import { AllocationGrid } from "./allocation-grid";

// Members & allocation (FR-TEAM-02): set each person's % per project for a week, for all the
// projects you administer, in one view. The planned limit (default 80%) is enforced strictly.

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

const weekText = (monday: string) =>
  `${format(parseISO(monday), "d MMM")} – ${format(parseISO(addDaysIso(monday, 4)), "d MMM yyyy")}`;

export default async function AllocationPage({ searchParams }: { searchParams: SearchParams }) {
  const viewer = await getViewer();
  // UX gate; the database refuses allocation changes from anyone else anyway.
  if (!viewer.isSysadmin && viewer.adminProjectIds.size === 0) forbidden();

  const sp = await searchParams;
  const today = todayIn(viewer.timezone);
  const currentMonday = workWeekOf(today).from;
  const raw = first(sp.week);
  const weekStart = raw && isIsoDate(raw) ? workWeekOf(raw).from : currentMonday;

  let grid: GridData | null = null;
  let failure: string | null = null;
  try {
    grid = await loadAllocationGrid(viewer, weekStart);
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    failure = error.message;
  }
  if (failure !== null || !grid) {
    return <p className="text-sm text-ink">{failure ?? "Could not load allocations."} Please refresh.</p>;
  }

  const weekOptions = Array.from({ length: 12 }, (_, k) => addDaysIso(currentMonday, (k - 3) * 7));
  if (!weekOptions.includes(weekStart)) weekOptions.push(weekStart);
  weekOptions.sort();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={`Week of ${weekText(weekStart)}`}
        title="Members & allocation"
        subtitle={`Plan each person's share of the week across ${viewer.isSysadmin ? "all projects" : "the projects you manage"}. Up to ${grid.cap}% can be planned; the rest stays free for ad hoc work.`}
        actions={
          <form method="get" action="/allocation" aria-label="Choose week" className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-[13px] text-ink-3">
              Week
              <AutoSubmitSelect name="week" defaultValue={weekStart} className="h-9 w-56">
                {weekOptions.map((monday) => (
                  <option key={monday} value={monday}>
                    {weekText(monday)}
                    {monday === currentMonday ? " (this week)" : ""}
                  </option>
                ))}
              </AutoSubmitSelect>
            </label>
            <noscript>
              <Button type="submit" variant="outline" size="sm">
                Show
              </Button>
            </noscript>
          </form>
        }
      />

      <Panel
        padded={false}
        title="Allocation by person and project"
        subtitle="Only members of a project can be allocated to it. Add people to projects on the project's Members tab."
      >
        {grid.projects.length === 0 ? (
          <div className="px-6 pb-6">
            <EmptyState title="No projects to allocate yet." body="Create a project first, then add its members." />
          </div>
        ) : (
          // key: reset the grid's typed values when the week changes.
          <AllocationGrid
            key={weekStart}
            action={saveWeekAllocations}
            weekStart={weekStart}
            weekLabel={weekText(weekStart)}
            cap={grid.cap}
            projects={grid.projects}
            people={grid.people}
            cells={grid.cells}
          />
        )}
      </Panel>
    </div>
  );
}
