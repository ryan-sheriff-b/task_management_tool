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
import { AllocationsSection, LeaveSection, MembersSection, SettingsSection } from "./sections";

// S4 Project screen, setup part (FR-TEAM-02, FR-TEAM-03). Items and stage counts arrive in block 3.

export default async function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const parsedId = z.uuid().safeParse(projectId);
  if (!parsedId.success) {
    notFound();
  }

  try {
    return await ProjectDetail({ projectId: parsedId.data });
  } catch (error) {
    if (error instanceof DataError) {
      return <p className="text-lg text-destructive">{error.message} Please refresh.</p>;
    }
    throw error;
  }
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
  const [allocations, overAllocations, leave, directory] = await Promise.all([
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

      <p className="text-lg text-muted-foreground">Work items and stage counts arrive in block 3.</p>
    </div>
  );
}
