import type React from "react";
import Link from "next/link";
import { format, parseISO } from "date-fns";
import { z } from "zod";
import { Info, PanelRightOpen } from "lucide-react";
import { AutoSubmitSelect } from "@/components/auto-submit-select";
import { flatParams } from "@/components/dash/pager";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";
import { EmptyState } from "@/components/dash/empty-state";
import { Chip } from "@/components/dash/pill";
import { ItemPanelFromParams } from "@/components/item-panel/item-panel";
import { Button } from "@/components/ui/button";
import { DataError } from "@/lib/data/projects";
import { listHolidays } from "@/lib/data/holidays";
import { getTimesheet } from "@/lib/data/timesheet";
import { getViewer } from "@/lib/data/viewer";
import { createClient } from "@/lib/supabase/server";
import { addDaysIso, companyToday } from "@/lib/domain/dates";
import { formatDuration, type Timesheet, type TimesheetRow } from "@/lib/domain/timesheet";
import { cn } from "@/lib/utils";
import { resolveWeek } from "../board/board-view";
import { WeekNavigator } from "../board/week-navigator";

// Timesheet (FR-AVL-01): a read-only weekly grid of where a person's time went – completed tasks on
// their work date (estimate), non-project time and leave – like a classic timesheet, but filled
// from StandupHub data instead of typed hours. People you can see (RLS) can be selected.

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function TimesheetPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const params = flatParams(sp);

  let content: React.ReactNode = null;
  let failure: string | null = null;
  let data: Awaited<ReturnType<typeof load>> | null = null;
  try {
    data = await load(params);
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    failure = error.message;
  }
  if (failure !== null) return <p className="text-sm text-ink">{failure} Please refresh.</p>;
  if (data) content = <TimesheetView {...data} params={params} />;
  return (
    <>
      {content}
      <ItemPanelFromParams searchParams={searchParams} />
    </>
  );
}

async function load(params: Record<string, string>) {
  const viewer = await getViewer();
  const today = companyToday();
  const { week, currentWeek } = resolveWeek(params.week, today);
  const person = z.uuid().safeParse(params.person).success ? params.person : viewer.userId;

  const supabase = await createClient();
  const [peopleRes, sheet, holidays] = await Promise.all([
    // People the viewer may see (RLS); archived people are left out of the picker.
    supabase.from("profiles").select("id, name").is("archived_at", null).order("name"),
    getTimesheet(person, week.from),
    listHolidays(),
  ]);
  if (peopleRes.error) {
    console.error("[timesheet] people failed", { code: peopleRes.error.code });
    throw new DataError("Could not load people.");
  }
  const people = peopleRes.data ?? [];
  const personName = people.find((p) => p.id === person)?.name ?? (person === viewer.userId ? viewer.name : "This person");
  return {
    viewerId: viewer.userId,
    person,
    personName,
    people,
    sheet,
    monday: week.from,
    currentMonday: currentWeek.from,
    today,
    holidayNames: new Map(holidays.map((h) => [h.date, h.name])),
  };
}

function TimesheetView({
  viewerId,
  person,
  personName,
  people,
  sheet,
  monday,
  currentMonday,
  today,
  holidayNames,
  params,
}: Awaited<ReturnType<typeof load>> & { params: Record<string, string> }) {
  const sunday = addDaysIso(monday, 6);
  const keep: Record<string, string> = person === viewerId ? {} : { person };
  const itemHref = (id: string) => {
    const q = new URLSearchParams(params);
    q.set("item", id);
    return `/timesheet?${q.toString()}`;
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={person === viewerId ? "My timesheet" : "Timesheet"}
        title={person === viewerId ? "Timesheet" : `${personName} · Timesheet`}
        subtitle="Read-only. Filled from completed tasks, non-project time and leave."
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <form method="get" action="/timesheet" aria-label="Choose a person" className="flex items-center gap-2">
              {params.week ? <input type="hidden" name="week" value={params.week} /> : null}
              <label className="flex items-center gap-2 text-[13px] text-ink-3">
                Person
                <AutoSubmitSelect name="person" defaultValue={person} className="h-9 w-56">
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id === viewerId ? `${p.name} (me)` : p.name}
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
            <WeekNavigator basePath="/timesheet" params={keep} weekFrom={monday} weekTo={sunday} currentMonday={currentMonday} />
          </div>
        }
      />

      <p className="flex items-start gap-2.5 rounded-[10px] border border-[color-mix(in_srgb,var(--focus)_35%,transparent)] bg-[color-mix(in_srgb,var(--focus)_7%,transparent)] px-4 py-3 text-[13px] text-ink-2">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-focus" />
        <span>
          A task appears once it is marked <strong className="font-medium text-ink">Done</strong>: its estimate counts on its due date
          if that is earlier, otherwise on the day it was completed. Non-project time and leave come from My Day.
        </span>
      </p>

      {sheet === null ? (
        <Panel>
          <EmptyState title="You cannot see this person’s timesheet." body="You can see your own and people who share a project with you." />
        </Panel>
      ) : (
        <TimesheetTable sheet={sheet} today={today} holidayNames={holidayNames} itemHref={itemHref} />
      )}
    </div>
  );
}

function TimesheetTable({
  sheet,
  today,
  holidayNames,
  itemHref,
}: {
  sheet: Timesheet;
  today: string;
  holidayNames: Map<string, string>;
  itemHref: (id: string) => string;
}) {
  const weekend = (i: number) => i >= 5;
  const cellTone = (i: number, day: string) =>
    cn(day === today && "bg-[color-mix(in_srgb,var(--focus)_6%,transparent)]", (weekend(i) || holidayNames.has(day)) && "bg-control/50");

  return (
    <Panel padded={false}>
      <div className="overflow-x-auto [scrollbar-width:thin]">
        <table className="w-full min-w-[960px] border-collapse text-[13px]" aria-label="Timesheet">
          <thead>
            <tr className="border-b border-border text-left">
              <th scope="col" className="w-[22%] px-5 py-3 text-xs font-semibold text-ink-2">Projects</th>
              <th scope="col" className="w-[26%] border-r border-border px-4 py-3 text-xs font-semibold text-ink-2">Work</th>
              {sheet.days.map((day, i) => (
                <th key={day} scope="col" className={cn("px-3 py-2.5 text-left align-bottom", cellTone(i, day))}>
                  <span className={cn("block text-xs font-semibold", day === today ? "text-focus" : "text-ink-2")}>
                    {format(parseISO(day), "EEE")}
                  </span>
                  <span className="num block text-[11px] font-normal text-ink-3">{format(parseISO(day), "d MMM")}</span>
                  {holidayNames.has(day) ? (
                    <span className="block max-w-[7rem] truncate text-[10px] font-medium text-warning" title={holidayNames.get(day)}>
                      {holidayNames.get(day)}
                    </span>
                  ) : null}
                </th>
              ))}
              <th scope="col" className="border-l border-border px-4 py-3 text-right text-xs font-semibold text-ink-2">Total</th>
            </tr>
          </thead>
          <tbody>
            {sheet.rows.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-5 py-12 text-center text-[13px] text-ink-3">
                  Nothing recorded this week yet: no completed tasks, non-project time or leave.
                </td>
              </tr>
            ) : (
              sheet.rows.map((row) => <Row key={row.key} row={row} days={sheet.days} cellTone={cellTone} itemHref={itemHref} />)
            )}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-border bg-control/60 font-semibold">
              <th scope="row" colSpan={2} className="border-r border-border px-5 py-3 text-left text-[13px] text-ink">
                Total
              </th>
              {sheet.dayTotals.map((h, i) => (
                <td key={sheet.days[i]} className={cn("num px-3 py-3 text-ink", cellTone(i, sheet.days[i]))}>
                  {h > 0 ? formatDuration(h) : "0m"}
                </td>
              ))}
              <td className="num border-l border-border px-4 py-3 text-right text-ink">{formatDuration(sheet.total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </Panel>
  );
}

function Row({
  row,
  days,
  cellTone,
  itemHref,
}: {
  row: TimesheetRow;
  days: string[];
  cellTone: (i: number, day: string) => string;
  itemHref: (id: string) => string;
}) {
  return (
    <tr className="border-b border-border transition-colors last:border-b-0 hover:bg-row-hover">
      <td className="px-5 py-3 align-top">
        <span className="flex min-w-0 items-center gap-2">
          <Chip
            className={cn(
              "h-5 shrink-0 px-1.5 text-[10.5px]",
              row.kind === "leave" ? "text-warning" : row.kind === "non_project" ? "text-ink-3" : "text-focus",
            )}
          >
            {row.kind === "leave" ? "Leave" : row.kind === "non_project" ? "Non-project" : "Task"}
          </Chip>
          <span className="truncate text-ink" title={row.projectLabel}>
            {row.kind === "non_project" ? "Non-project activity" : row.projectLabel}
          </span>
        </span>
      </td>
      <td className="border-r border-border px-4 py-3 align-top">
        {row.itemId ? (
          <Link
            href={itemHref(row.itemId)}
            scroll={false}
            title={`Open ${row.itemKey ?? "task"} in the side panel`}
            className="group/task -mx-1.5 -my-1 flex min-w-0 items-start gap-1.5 rounded-md px-1.5 py-1 transition-colors hover:bg-[color-mix(in_srgb,var(--focus)_8%,transparent)] focus-visible:ring-2 focus-visible:ring-focus/50 focus-visible:outline-none"
          >
            <span className="min-w-0">
              {row.itemKey ? (
                <span className="mr-1.5 font-mono text-[12px] font-semibold whitespace-nowrap text-focus">{row.itemKey}</span>
              ) : null}
              <span className="font-medium text-focus decoration-focus/40 underline-offset-4 group-hover/task:underline">
                {row.work}
              </span>
            </span>
            <PanelRightOpen
              aria-hidden="true"
              className="mt-0.5 size-3.5 shrink-0 text-focus opacity-60 transition-opacity group-hover/task:opacity-100"
            />
            <span className="sr-only">(opens in the side panel)</span>
          </Link>
        ) : (
          <span className="line-clamp-2 font-medium text-ink">{row.work}</span>
        )}
        {row.detail ? <span className="mt-0.5 block text-[11px] text-ink-3">{row.detail}</span> : null}
      </td>
      {row.hours.map((h, i) => (
        <td key={days[i]} className={cn("num px-3 py-3 align-top", h > 0 ? "text-ink" : "text-ink-3", cellTone(i, days[i]))}>
          {formatDuration(h)}
        </td>
      ))}
      <td className="num border-l border-border px-4 py-3 text-right align-top font-semibold text-ink">{formatDuration(row.total)}</td>
    </tr>
  );
}
