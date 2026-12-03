import type React from "react";
import { PagedDataTable } from "@/components/dash/paged-data-table";
import { format, parseISO } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { z } from "zod";
import { ActionForm } from "@/components/action-form";
import { AutoSubmitSelect } from "@/components/auto-submit-select";
import { DataTableCell, DataTableHead, DataTableHeader, DataTableRow } from "@/components/dash/data-table";
import { Panel } from "@/components/dash/panel";
import { ItemPanelFromParams } from "@/components/item-panel/item-panel";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { DataError } from "@/lib/data/projects";
import { listRecentStandups } from "@/lib/data/standups";
import { getViewer } from "@/lib/data/viewer";
import { COMPANY_TIME_ZONE, companyToday } from "@/lib/domain/dates";
import { createClient } from "@/lib/supabase/server";
import { startStandup } from "../standup/actions";
import { flatParams } from "@/components/dash/pager";
import { parsePageRequest, slicePage } from "@/lib/domain/paging";
import { WeekNavigator } from "./week-navigator";
import {
  BoardView,
  resolveWeek,
  tzShortName,
  type BoardMember,
  type BoardSession,
} from "./board-view";

// Team Board (S2; FR-UPD-04, FR-AVL-03, FR-BLK-02, FR-STD-01/07). People are organised by project:
// everyone the viewer may see – people on projects and invited people not yet on one – with a
// Project filter, the week selector, and a standup per project (project admins) or for everyone
// (system admins). RLS decides visibility (migration 0011).

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const NO_PROJECT = "none";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function TeamBoardPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const projectRaw = first(sp.project);
  const projectFilter =
    projectRaw === NO_PROJECT ? NO_PROJECT : z.uuid().safeParse(projectRaw).success ? projectRaw! : null;
  const itemParsed = z.uuid().safeParse(first(sp.item));

  // Load inside try (DataError → friendly message); build JSX outside it.
  let board: React.ReactNode;
  let failure: string | null = null;
  try {
    board = await Board({
      projectFilter,
      weekRaw: first(sp.week),
      openItem: itemParsed.success ? itemParsed.data : null,
      params: flatParams(sp),
    });
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    failure = error.message;
  }
  if (failure !== null) {
    return <p className="text-sm text-ink">{failure} Please refresh.</p>;
  }
  return (
    <>
      {board}
      <ItemPanelFromParams searchParams={searchParams} />
    </>
  );
}

type ProjectRow = { id: string; key: string; name: string; standupTime: string; timeboxMin: number; timezone: string };
type Person = { id: string; name: string };
type Invitation = { id: string; email: string; name: string | null; createdAt: string; projectKeys: string[] };

function fail(context: string, code: string | undefined): never {
  console.error(`[board] ${context} failed`, { code });
  throw new DataError(`Could not load ${context}.`);
}

/**
 * Everyone the viewer may see, decided by profiles RLS (private.can_view_user): system admins see
 * every profile; others see themselves and people who share a project with them. The company
 * directory (user_directory) is deliberately not used here: a Lead cannot see other projects'
 * memberships, updates or availability, so those people would show as "Not on a project",
 * "Not submitted" and "—", and their /people page would be forbidden.
 */
async function listPeople(): Promise<Person[]> {
  const supabase = await createClient();
  // Archived people (migration 0023) are not on the board.
  const { data, error } = await supabase.from("profiles").select("id, name").is("archived_at", null).order("name");
  if (error) fail("people", error.code);
  return (data ?? []).map((p) => ({ id: p.id, name: p.name }));
}

async function Board({
  projectFilter,
  weekRaw,
  openItem,
  params,
}: {
  projectFilter: string | null;
  weekRaw: string | undefined;
  openItem: string | null;
  /** Current query values (filters and page numbers), kept on pager links. */
  params: Record<string, string>;
}) {
  const viewer = await getViewer();
  const supabase = await createClient();

  const [people, membershipsRes, projectsRes, invitesRes] = await Promise.all([
    listPeople(),
    supabase.from("project_members").select("user_id, project_id"),
    // Active projects only: archived ones are read-only and cannot run standups (migration 0023).
    supabase.from("projects").select("id, key, name, standup_time, timebox_min, timezone").is("archived_at", null).order("key"),
    supabase
      .from("invitations")
      .select("id, email, name, created_at, invitation_projects(projects(key))")
      .is("accepted_at", null)
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false }),
  ]);
  if (membershipsRes.error) fail("project members", membershipsRes.error.code);
  if (projectsRes.error) fail("projects", projectsRes.error.code);
  if (invitesRes.error) fail("invitations", invitesRes.error.code);

  const projects: ProjectRow[] = (projectsRes.data ?? []).map((p) => ({
    id: p.id,
    key: p.key,
    name: p.name,
    standupTime: p.standup_time.slice(0, 5),
    timeboxMin: p.timebox_min,
    timezone: p.timezone,
  }));
  const projectById = new Map(projects.map((p) => [p.id, p]));

  // Each person's projects (only memberships the viewer can see).
  const projectsOf = new Map<string, { id: string; key: string }[]>();
  for (const m of membershipsRes.data ?? []) {
    const p = projectById.get(m.project_id);
    if (!p) continue;
    projectsOf.set(m.user_id, [...(projectsOf.get(m.user_id) ?? []), { id: p.id, key: p.key }]);
  }
  const everyone: BoardMember[] = people.map((p) => ({
    userId: p.id,
    name: p.name,
    projects: (projectsOf.get(p.id) ?? []).sort((a, b) => a.key.localeCompare(b.key)),
  }));
  const onNoProject = everyone.filter((m) => m.projects.length === 0);
  const countIn = (projectId: string) => everyone.filter((m) => m.projects.some((p) => p.id === projectId)).length;

  // An unknown project id (not visible to the viewer) falls back to everyone.
  const selected = projectFilter && projectFilter !== NO_PROJECT ? (projectById.get(projectFilter) ?? null) : null;
  const filter = projectFilter === NO_PROJECT ? NO_PROJECT : selected ? selected.id : null;
  const members =
    filter === NO_PROJECT
      ? onNoProject
      : selected
        ? everyone.filter((m) => m.projects.some((p) => p.id === selected.id))
        : everyone;

  // Business dates in the company time zone (migration 0026); clock times stay in the viewer's.
  const timezone = COMPANY_TIME_ZONE;
  const today = companyToday();
  const { week, currentWeek, isCurrentWeek } = resolveWeek(weekRaw, today);

  const linkParams: Record<string, string> = {};
  if (filter) linkParams.project = filter;
  if (!isCurrentWeek) linkParams.week = week.from;

  // Recent standups: the selected project's, or every session the viewer can see.
  const recent = await listRecentStandups(8, selected?.id);
  const sessions: BoardSession[] = recent.map((s) => {
    const p = s.projectId ? projectById.get(s.projectId) : null;
    return {
      id: s.id,
      href: `/standup/${s.id}`,
      date: s.date,
      label: s.projectId ? (p ? `${p.key} ${p.name}` : "Project") : "Everyone",
      ended: s.endedAt !== null,
    };
  });

  // Start standup: the selected project (its admins, or a system admin), or everyone (system admins).
  const startTarget: { projectId: string; label: string } | null = selected
    ? viewer.isSysadmin || viewer.adminProjectIds.has(selected.id)
      ? { projectId: selected.id, label: `Start standup · ${selected.key}` }
      : null
    : filter === null && viewer.isSysadmin
      ? { projectId: "all", label: "Start standup for everyone" }
      : null;

  const eyebrow = [
    format(parseISO(today), "EEEE, d MMM yyyy"),
    selected
      ? `Standup ${selected.standupTime} ${tzShortName(selected.timezone)} · ${selected.timeboxMin} min`
      : `${everyone.length} people · ${projects.length} project${projects.length === 1 ? "" : "s"}`,
  ].join(" · ");
  const title = selected ? `${selected.key} · ${selected.name}` : filter === NO_PROJECT ? "Not on a project" : "Team Board";

  const headerActions = (
    <>
      <form method="get" action="/board" aria-label="Board filters" className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        {openItem ? <input type="hidden" name="item" value={openItem} /> : null}
        <label className="flex w-full items-center gap-2 text-[13px] text-ink-3 sm:w-auto">
          Project
          <AutoSubmitSelect name="project" defaultValue={filter ?? ""} className="h-9 min-w-0 flex-1 sm:w-64 sm:flex-none">
            <option value="">All people · {everyone.length}</option>
            {viewer.isSysadmin || onNoProject.length > 0 || filter === NO_PROJECT ? (
              <option value={NO_PROJECT}>Not on a project · {onNoProject.length}</option>
            ) : null}
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.key} · {p.name} · {countIn(p.id)}
              </option>
            ))}
          </AutoSubmitSelect>
        </label>
        {isCurrentWeek ? null : <input type="hidden" name="week" value={week.from} />}
        <noscript>
          <Button type="submit" variant="outline" size="sm">
            Apply
          </Button>
        </noscript>
      </form>
      <WeekNavigator
        basePath="/board"
        params={filter ? { project: filter } : {}}
        weekFrom={week.from}
        weekTo={week.to}
        currentMonday={currentWeek.from}
      />
      {startTarget ? (
        <ActionForm action={startStandup} label={startTarget.label} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="projectId" value={startTarget.projectId} />
          <SubmitButton size="lg">{startTarget.label}</SubmitButton>
        </ActionForm>
      ) : null}
    </>
  );

  const board = await BoardView({
    eyebrow,
    title,
    headerActions,
    timezone,
    today,
    week,
    members,
    basePath: "/board",
    linkParams,
    pagingParams: params,
    pageReq: parsePageRequest(params.page, params.size),
    sessions,
    showProjects: !selected,
    emptyLabel:
      filter === NO_PROJECT
        ? "Everyone you can see is on a project."
        : selected
          ? `No one is on ${selected.key} yet.`
          : "No people to show yet.",
  });

  const invitations: Invitation[] = (invitesRes.data ?? []).map((i) => ({
    id: i.id,
    email: i.email,
    name: i.name,
    createdAt: i.created_at,
    projectKeys: ((i.invitation_projects ?? []) as Array<{ projects: { key: string } | null }>)
      .map((ip) => ip.projects?.key)
      .filter((k): k is string => Boolean(k)),
  }));
  const shownInvitations = selected
    ? invitations.filter((i) => i.projectKeys.includes(selected.key))
    : filter === NO_PROJECT
      ? invitations.filter((i) => i.projectKeys.length === 0)
      : invitations;
  const invitePage = slicePage(shownInvitations, parsePageRequest(params.invPage, params.invSize));

  return (
    <div className="flex flex-col gap-6">
      {board}
      {shownInvitations.length > 0 ? (
        <Panel
          title={`Invited – not signed in yet (${shownInvitations.length})`}
          subtitle="They appear on the board once they sign in. Manage invitations in Admin."
          padded={false}
        >
          <PagedDataTable
            label="Pending invitations"
            paging={{ basePath: "/board", params, prefix: "inv", page: invitePage.page, size: invitePage.size, total: invitePage.total }}
            header={
              <DataTableHeader>
              <DataTableRow>
                <DataTableHead className="pl-6">Person</DataTableHead>
                <DataTableHead>Projects</DataTableHead>
                <DataTableHead className="pr-6">Invited</DataTableHead>
              </DataTableRow>
            </DataTableHeader>
            }
            rows={invitePage.rows.map((i) => (
                <DataTableRow key={i.id}>
                  <DataTableCell className="pl-6 whitespace-normal">
                    <span className="block text-[13px] font-medium text-ink">{i.name ?? i.email}</span>
                    {i.name ? <span className="block text-xs text-ink-3">{i.email}</span> : null}
                  </DataTableCell>
                  <DataTableCell className="text-ink-2">
                    {i.projectKeys.length > 0 ? i.projectKeys.join(" · ") : "Not on a project"}
                  </DataTableCell>
                  <DataTableCell className="pr-6 text-ink-3">
                    {format(new TZDate(i.createdAt, viewer.timezone), "d MMM yyyy")}
                  </DataTableCell>
                </DataTableRow>
              ))}
          />
        </Panel>
      ) : null}
    </div>
  );
}
