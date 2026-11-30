import Link from "next/link";
import { FolderKanban } from "lucide-react";
import { DataTable, DataTableBody, DataTableCell, DataTableHead, DataTableHeader, DataTableRow } from "@/components/dash/data-table";
import { EmptyState } from "@/components/dash/empty-state";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";
import { Chip, Pill, type Tone } from "@/components/dash/pill";
import { requireUser, getProfile } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

export default async function ProjectsPage() {
  const [profile, user] = await Promise.all([getProfile(), requireUser()]);
  const supabase = await createClient();

  // RLS limits both queries to projects the caller is a member of (or every project for a system admin).
  const [projectsResult, membershipsResult] = await Promise.all([
    supabase.from("projects").select("id, key, name, client_code").order("name"),
    supabase.from("project_members").select("project_id, project_role").eq("user_id", user.id),
  ]);

  if (projectsResult.error) {
    console.error("[projects] list query failed", { code: projectsResult.error.code });
    return (
      <>
        <PageHeader title="Projects" />
        <Panel>
          <p role="alert" className="tone-critical tint rounded-[10px] p-3 text-[13px] text-ink">
            Could not load projects. Please refresh.
          </p>
        </Panel>
      </>
    );
  }

  const projects = projectsResult.data;
  const count = projects.length;

  if (membershipsResult.error) {
    console.error("[projects] membership query failed", { code: membershipsResult.error.code });
  }
  const roleByProject = new Map<string, "admin" | "member">(
    (membershipsResult.error ? [] : membershipsResult.data).map((m) => [m.project_id, m.project_role] as const),
  );
  const isSysadmin = profile.global_role === "system_admin";

  return (
    <>
      <PageHeader
        title="Projects"
        subtitle={`${count} ${count === 1 ? "project" : "projects"} you can access`}
      />

      {count === 0 ? (
        <Panel>
          <EmptyState
            icon={<FolderKanban />}
            title="No projects yet"
            body="You are not a member of any project. Ask a project manager to add you."
          />
        </Panel>
      ) : (
        <Panel padded={false}>
          <DataTable label="Projects you can access">
            <DataTableHeader>
              <DataTableRow>
                <DataTableHead>Key</DataTableHead>
                <DataTableHead>Name</DataTableHead>
                <DataTableHead>Client</DataTableHead>
                <DataTableHead>Your role</DataTableHead>
              </DataTableRow>
            </DataTableHeader>
            <DataTableBody>
              {projects.map((project) => {
                const role = roleFor(roleByProject.get(project.id), isSysadmin, membershipsResult.error !== null);
                return (
                  <DataTableRow key={project.id}>
                    <DataTableCell>
                      <Chip className="font-mono">{project.key}</Chip>
                    </DataTableCell>
                    <DataTableCell>
                      <Link
                        href={`/projects/${project.id}`}
                        className="font-medium text-ink underline-offset-4 hover:underline"
                      >
                        {project.name}
                      </Link>
                    </DataTableCell>
                    <DataTableCell className="text-ink-2">{project.client_code}</DataTableCell>
                    <DataTableCell>
                      <Pill tone={role.tone}>{role.label}</Pill>
                    </DataTableCell>
                  </DataTableRow>
                );
              })}
            </DataTableBody>
          </DataTable>
        </Panel>
      )}
    </>
  );
}

/** Role label for a project row. PM = project admin; sysadmins outside the project see their global role. */
function roleFor(
  projectRole: "admin" | "member" | undefined,
  isSysadmin: boolean,
  membershipUnknown: boolean,
): { label: string; tone: Tone } {
  if (projectRole === "admin") return { label: "PM", tone: "info" };
  if (projectRole === "member") return { label: "Member", tone: "muted" };
  if (membershipUnknown) return { label: "Unavailable", tone: "muted" };
  if (isSysadmin) return { label: "System admin", tone: "neutral" };
  return { label: "No role", tone: "muted" };
}
