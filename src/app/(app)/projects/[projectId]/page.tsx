import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { z } from "zod";
import { Separator } from "@/components/ui/separator";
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
    return <p className="text-lg text-destructive">{loadError} Please refresh.</p>;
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

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-4">
        <Link href="/projects" className="text-lg underline-offset-4 hover:underline">
          Back to projects
        </Link>
        <div className="flex flex-col gap-2">
          <p className="font-mono text-xl text-muted-foreground">{project.key}</p>
          <h1 className="text-5xl font-semibold tracking-tight">{project.name}</h1>
          <p className="text-2xl">Client {project.clientCode}</p>
        </div>
      </div>

      <StageCounts project={project} items={items} />
      <ItemsSection
        project={project}
        items={items}
        members={members}
        canCreate={canEdit}
        today={today}
        timeZone={profile.timezone}
      />
      <Separator />
      <SettingsSection project={project} canEdit={canEdit} />
      <Separator />
      <MembersSection
        projectId={projectId}
        members={members}
        directory={directory}
        canEdit={canEdit}
        currentUserId={profile.id}
      />
      <Separator />
      <AllocationsSection
        projectId={projectId}
        members={members}
        allocations={allocations}
        overAllocations={overAllocations}
        canEdit={canEdit}
      />
      <Separator />
      <LeaveSection projectId={projectId} members={members} leave={leave} canEdit={canEdit} />
    </div>
  );
}
