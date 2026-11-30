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
import { StatTile } from "@/components/dash/stat-tile";
import { PageHeader } from "@/components/dash/page-header";
import { Chip } from "@/components/dash/pill";
import { buttonVariants } from "@/components/ui/button";
import { effectiveRemaining } from "@/lib/domain/availability";
import { formatHours } from "@/components/dash/availability-bar";
import { flagsFor } from "@/lib/domain/flags";
import { AllocationsSection, LeaveSection, MembersSection, SettingsSection } from "./sections";
import { ItemsSection, StageCounts } from "./items-section";

// S4 Project screen: stage counts, items (FR-ITEM-01, FR-SDLC-05) and setup (FR-TEAM-02/03).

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
    detail = await ProjectDetail({ projectId: parsedId.data });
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

async function ProjectDetail({ projectId }: { projectId: string }) {
  const [profile, project] = await Promise.all([getProfile(), getProject(projectId)]);
  // RLS returns no row for a project the caller cannot see, so a missing row means no access.
  if (!project) {
    forbidden();
  }

  const members = await listProjectMembers(projectId);
  const myRole = members.find((m) => m.userId === profile.id)?.role;
  // UX only: decides which controls to render. RLS enforces the same rule on every write.
  const canEdit = myRole === "admin" || profile.global_role === "system_admin";

  const memberIds = members.map((m) => m.userId);
  const today = todayIn(profile.timezone);
  const [items, allocations, overAllocations, leave, directory] = await Promise.all([
    listProjectItems(projectId),
    listProjectAllocations(projectId),
    overAllocationsByUser(memberIds),
    listUpcomingLeave(memberIds, today),
    canEdit ? listDirectory() : Promise.resolve([]),
  ]);

  // Summary tiles from the same rows the panels show (no new queries).
  const open = items.filter((i) => i.stage < 8);
  const closedCount = items.length - open.length;
  let hoursLeft = 0;
  let withoutEstimate = 0;
  for (const item of open) {
    const eff = effectiveRemaining({
      remainingH: item.remainingH,
      estimateH: item.estimateH,
      defaultEstimateH: project.defaultEstimateH,
    });
    hoursLeft += eff.hours;
    if (eff.estimateMissing) withoutEstimate += 1;
  }
  const staleCount = open.filter((i) => flagsFor(i, { staleDays: project.staleDays }, today, profile.timezone).includes("stale")).length;
  const blockedCount = open.filter((i) => i.isBlocked).length;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={`Client ${project.clientCode}`}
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

      <section aria-label="Key metrics" className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Open items"
          value={open.length}
          meta={`${closedCount} closed item${closedCount === 1 ? "" : "s"} listed`}
        />
        <StatTile
          label="Hours left"
          value={formatHours(hoursLeft)}
          unit="h"
          meta={
            withoutEstimate > 0
              ? `${withoutEstimate} without an estimate, counted at ${project.defaultEstimateH} h`
              : "Every open item has an estimate or hours left"
          }
        />
        <StatTile
          label="Stale items"
          value={staleCount}
          meta={`Stale after ${project.staleDays} working day${project.staleDays === 1 ? "" : "s"} in a stage`}
          note={staleCount > 0 ? { tone: "warning", text: `${staleCount} past the stale limit` } : undefined}
        />
        <StatTile
          label="Blocked items"
          value={blockedCount}
          meta="Items with an open blocker"
          note={blockedCount > 0 ? { tone: "critical", text: `${blockedCount} blocked` } : undefined}
        />
      </section>

      <StageCounts project={project} items={items} />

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

      <LeaveSection projectId={projectId} members={members} leave={leave} canEdit={canEdit} />

      <ItemsSection
        project={project}
        items={items}
        members={members}
        canCreate={canEdit}
        today={today}
        timeZone={profile.timezone}
      />

      <SettingsSection project={project} canEdit={canEdit} />
    </div>
  );
}
