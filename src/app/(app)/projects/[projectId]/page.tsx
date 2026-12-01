import type { ReactNode } from "react";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { z } from "zod";
import { ArrowLeftIcon } from "lucide-react";
import { getProfile } from "@/lib/auth/guards";
import {
  DataError,
  getProject,
  listDirectory,
  listProjectAllocations,
  listProjectMembers,
  listUpcomingLeave,
  overAllocationsByUser,
} from "@/lib/data/projects";
import { todayIn } from "@/lib/domain/dates";
import { listProjectItems } from "@/lib/data/items";
import { ItemPanelFromParams } from "@/components/item-panel/item-panel";
import { PageHeader } from "@/components/dash/page-header";
import { Chip } from "@/components/dash/pill";
import { buttonVariants } from "@/components/ui/button";
import { AllocationsSection, LeaveSection, MembersSection, SettingsSection } from "./sections";
import { AllocationSummary, ItemsSection, StageCounts, parseItemFilters, type ItemFilters } from "./items-section";
import { ProjectTabs, parseProjectTab, type ProjectTab } from "./project-tabs";

// S4 Project screen, in tabs (`?tab=`): work items with stage counts and filters (FR-ITEM-01,
// FR-SDLC-05), members and allocation (FR-TEAM-02), leave (FR-TEAM-03), settings.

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
      filters: parseItemFilters(first(sp.stage), first(sp.assignee)),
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
  filters,
}: {
  projectId: string;
  tab: ProjectTab;
  filters: ItemFilters;
}) {
  const [profile, project] = await Promise.all([getProfile(), getProject(projectId)]);
  // RLS returns no row for a project the caller cannot see, so a missing row means no access.
  if (!project) {
    forbidden();
  }

  // Members are needed on every tab (header count, forms, names).
  const members = await listProjectMembers(projectId);
  const myRole = members.find((m) => m.userId === profile.id)?.role;
  // UX only: decides which controls to render. RLS enforces the same rule on every write.
  const canEdit = myRole === "admin" || profile.global_role === "system_admin";
  const memberIds = members.map((m) => m.userId);
  const today = todayIn(profile.timezone);

  // Load only what the active tab shows.
  let body: ReactNode = null;
  if (tab === "items") {
    const [items, allocations] = await Promise.all([listProjectItems(projectId), listProjectAllocations(projectId)]);
    body = (
      <>
        <StageCounts project={project} items={items} today={today} timeZone={profile.timezone} />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <ItemsSection
            project={project}
            items={items}
            members={members}
            canCreate={canEdit}
            today={today}
            timeZone={profile.timezone}
            filters={filters}
          />
          <div className="flex flex-col gap-6">
            <AllocationSummary project={project} members={members} allocations={allocations} today={today} />
          </div>
        </div>
      </>
    );
  } else if (tab === "members") {
    const [allocations, overAllocations, directory] = await Promise.all([
      listProjectAllocations(projectId),
      overAllocationsByUser(memberIds),
      canEdit ? listDirectory() : Promise.resolve([]),
    ]);
    body = (
      <>
        <MembersSection
          projectId={projectId}
          members={members}
          directory={directory}
          canEdit={canEdit}
          currentUserId={profile.id}
          inviterName={profile.name}
          timeZone={profile.timezone}
        />
        <AllocationsSection
          projectId={projectId}
          members={members}
          allocations={allocations}
          overAllocations={overAllocations}
          canEdit={canEdit}
        />
      </>
    );
  } else if (tab === "leave") {
    const leave = await listUpcomingLeave(memberIds, today);
    body = (
      <>
        <LeaveSection projectId={projectId} members={members} leave={leave} canEdit={canEdit} />
        <p className="text-[13px] text-ink-3">
          Non-project time (training, pre-sales, interviews) is logged by each person on{" "}
          <Link href="/my-day" className="text-ink underline underline-offset-4">
            My Day
          </Link>{" "}
          and reduces their capacity on every project.
        </p>
      </>
    );
  } else {
    body = <SettingsSection project={project} canEdit={canEdit} />;
  }

  const memberCount = members.length;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={`Client ${project.clientCode} · ${memberCount} member${memberCount === 1 ? "" : "s"} · stale after ${project.staleDays} working day${project.staleDays === 1 ? "" : "s"} · default estimate ${project.defaultEstimateH} h · standup ${project.standupTime} · ${project.timeboxMin} min`}
        title={
          <span className="flex flex-wrap items-center gap-3">
            <Chip className="font-mono text-xs">{project.key}</Chip>
            <span>{project.name}</span>
          </span>
        }
        actions={
          <Link href="/projects" className={buttonVariants({ variant: "outline" })}>
            <ArrowLeftIcon aria-hidden="true" />
            Back to projects
          </Link>
        }
      />
      <ProjectTabs active={tab} />
      {body}
    </div>
  );
}
