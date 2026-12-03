import type { ReactNode } from "react";
import { format, parseISO } from "date-fns";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { z } from "zod";
import { ArchiveIcon, ArchiveRestoreIcon, ArrowLeftIcon } from "lucide-react";
import { getProfile } from "@/lib/auth/guards";
import {
  DataError,
  getProject,
  listDirectory,
  listProjectMembers,
  openTaskCountsByAssignee,
} from "@/lib/data/projects";
import { COMPANY_TIME_ZONE, companyToday } from "@/lib/domain/dates";
import { listProjectItems } from "@/lib/data/items";
import { getViewer } from "@/lib/data/viewer";
import { getHolidaySet } from "@/lib/data/holidays";
import { flatParams } from "@/components/dash/pager";
import { parsePageRequest } from "@/lib/domain/paging";
import { ItemPanelFromParams } from "@/components/item-panel/item-panel";
import { PageHeader } from "@/components/dash/page-header";
import { Chip } from "@/components/dash/pill";
import { buttonVariants } from "@/components/ui/button";
import { ConfirmActionButton } from "@/components/confirm-action-button";
import { Pill } from "@/components/dash/pill";
import { setProjectArchived } from "../actions";
import { MembersSection, SettingsSection } from "./sections";
import { PlannedHoursByMember, PhaseBoardPanel } from "./items-section";
import { ProjectTabs, parseProjectTab, type ProjectTab } from "./project-tabs";

// S4 Project screen, in tabs (`?tab=`): work items with the phase pipeline and filters (FR-ITEM-01,
// FR-SDLC-05), members (FR-TEAM-02), settings. Leave is logged by each person on My Day. Planned load comes from task hours.

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: SearchParams;
}) {
  const { projectId } = await params;
  const parsedId = z.uuid().safeParse(projectId);
  if (!parsedId.success) {
    notFound();
  }

  // Awaited (not rendered as <ProjectDetail/>) so a DataError is caught here.
  let detail: Awaited<ReturnType<typeof ProjectDetail>> | null = null;
  let loadError: string | null = null;
  try {
    const sp = await searchParams;
    detail = await ProjectDetail({
      projectId: parsedId.data,
      tab: parseProjectTab(first(sp.tab)),
      params: flatParams(sp),
    });
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    loadError = error.message;
  }
  if (loadError) {
    return <p className="text-sm text-ink">{loadError} Please refresh.</p>;
  }
  return (
    <>
      {detail}
      <ItemPanelFromParams searchParams={searchParams} />
    </>
  );
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

async function ProjectDetail({
  projectId,
  tab,
  params,
}: {
  projectId: string;
  tab: ProjectTab;
  /** Current query values (tab, filters, page numbers), kept on pager links. */
  params: Record<string, string>;
}) {
  const basePath = `/projects/${projectId}`;
  const [profile, project] = await Promise.all([getProfile(), getProject(projectId)]);
  // RLS returns no row for a project the caller cannot see, so a missing row means no access.
  if (!project) {
    forbidden();
  }

  // Members are needed on every tab (header count, forms, names).
  const members = await listProjectMembers(projectId);
  const myRole = members.find((m) => m.userId === profile.id)?.role;
  const isSysadmin = profile.global_role === "system_admin";
  // An archived project is read-only for everyone (migration 0023); a system admin can restore it.
  const archived = project.archivedAt !== null;
  // UX only: decides which controls to render. RLS and triggers enforce the same rules on every write.
  const canEdit = !archived && (myRole === "admin" || isSysadmin);
  const today = companyToday();

  // Load only what the active tab shows.
  let body: ReactNode = null;
  if (tab === "items") {
    // The phase board shows every open task; planned hours sit under it.
    const [items, viewer, holidays] = await Promise.all([listProjectItems(projectId), getViewer(), getHolidaySet()]);
    body = (
      <>
        <PhaseBoardPanel
          project={project}
          items={items}
          members={members}
          viewer={viewer}
          today={today}
          timeZone={COMPANY_TIME_ZONE}
          holidays={holidays}
          canCreate={canEdit}
          basePath={basePath}
          params={params}
        />
        <div className="grid gap-6 lg:grid-cols-2 2xl:grid-cols-3">
          <PlannedHoursByMember project={project} members={members} items={items} />
        </div>
      </>
    );
  } else if (tab === "members") {
    const [directory, openTasks] = canEdit
      ? await Promise.all([listDirectory(), openTaskCountsByAssignee(projectId)])
      : [[], new Map<string, number>()];
    body = (
      <>
        <MembersSection
          projectId={projectId}
          projectKey={project.key}
          members={members}
          openTasks={openTasks}
          directory={directory}
          canEdit={canEdit}
          currentUserId={profile.id}
          isSysadmin={isSysadmin}
          inviterName={profile.name}
          timeZone={profile.timezone}
          membersPage={parsePageRequest(params.membersPage, params.membersSize)}
          basePath={basePath}
          params={params}
        />
      </>
    );
  } else {
    body = <SettingsSection project={project} canEdit={canEdit} />;
  }

  const memberCount = members.length;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={`Client ${project.clientCode}${project.rocketlaneProjectId ? ` · RL ${project.rocketlaneProjectId}` : ""} · ${memberCount} member${memberCount === 1 ? "" : "s"} · stale after ${project.staleDays} working day${project.staleDays === 1 ? "" : "s"} · default estimate ${project.defaultEstimateH} h`}
        title={
          <span className="flex flex-wrap items-center gap-3">
            <Chip className="font-mono text-xs">{project.key}</Chip>
            <span>{project.name}</span>
            {archived ? <Pill tone="neutral">Archived</Pill> : null}
          </span>
        }
        subtitle={
          project.description ? (
            <span className="line-clamp-3 max-w-3xl whitespace-pre-line" title={project.description}>
              {project.description}
            </span>
          ) : undefined
        }
        actions={
          <span className="flex flex-wrap items-center gap-2">
            {isSysadmin ? (
              archived ? (
                <ConfirmActionButton
                  action={setProjectArchived}
                  fields={{ projectId: project.id, action: "restore" }}
                  label="Restore"
                  size="default"
                  icon={<ArchiveRestoreIcon aria-hidden="true" />}
                  title={`Restore ${project.key}?`}
                  description="The project becomes active again: Leads can add and edit tasks and members, and its open tasks count toward people's load again. People removed while it was archived are not added back."
                  confirmLabel="Restore project"
                  pendingLabel="Restoring…"
                />
              ) : (
                <ConfirmActionButton
                  action={setProjectArchived}
                  fields={{ projectId: project.id, action: "archive" }}
                  label="Archive"
                  size="default"
                  icon={<ArchiveIcon aria-hidden="true" />}
                  title={`Archive ${project.key}?`}
                  description="The project becomes read-only. All tasks, history and completed work are kept, but nobody can add, edit, assign or move tasks, change members or start standups. Its open tasks stop counting toward people's load. You can restore it later."
                  confirmLabel="Archive project"
                  pendingLabel="Archiving…"
                  destructive
                />
              )
            ) : null}
            <Link href="/projects" className={buttonVariants({ variant: "outline" })}>
              <ArrowLeftIcon aria-hidden="true" />
              Back to projects
            </Link>
          </span>
        }
      />
      {archived ? (
        <p role="note" className="flex items-center gap-2.5 rounded-[10px] border border-border bg-control px-4 py-3 text-[13px] text-ink-2">
          <Pill tone="neutral">Archived</Pill>
          <span>
            Read-only since {format(parseISO(project.archivedAt!), "d MMM yyyy")}. Tasks, history and completed work
            are kept; nothing can be changed{isSysadmin ? " until you restore it" : ""}.
          </span>
        </p>
      ) : null}
      <ProjectTabs active={tab} />
      {body}
    </div>
  );
}
