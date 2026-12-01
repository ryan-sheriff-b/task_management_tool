import Link from "next/link";
import { PagedDataTable } from "@/components/dash/paged-data-table";
import { ChevronRightIcon, FolderIcon } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { Input } from "@/components/ui/input";
import { DataTableCell, DataTableHead, DataTableHeader, DataTableRow } from "@/components/dash/data-table";
import { Chip } from "@/components/dash/pill";
import { EmptyState } from "@/components/dash/empty-state";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";
import { createClient } from "@/lib/supabase/server";
import { flatParams } from "@/components/dash/pager";
import { fetchPage } from "@/lib/data/paging";
import { parsePageRequest } from "@/lib/domain/paging";
import { getProfile } from "@/lib/auth/guards";
import { createProject } from "./actions";
import { SubmitButton } from "@/components/submit-button";

type ProjectRow = { id: string; key: string; name: string; client_code: string };

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const profile = await getProfile();
  const params = flatParams(await searchParams);
  const isSysadmin = profile.global_role === "system_admin";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Projects" subtitle="Projects you can see." />
      <ProjectList params={params} />
      {isSysadmin ? <NewProjectForm /> : null}
    </div>
  );
}

async function ProjectList({ params }: { params: Record<string, string> }) {
  const supabase = await createClient();
  // RLS limits this to projects the caller is a member of (or every project for a system admin).
  // Server-side pagination: only the requested page is read.
  const result = await fetchPage(parsePageRequest(params.page, params.size), (from, to) =>
    supabase.from("projects").select("id, key, name, client_code", { count: "exact" }).order("name").order("id").range(from, to),
  );

  if ("error" in result) {
    console.error("[projects] list query failed", { code: result.error.code });
    return (
      <Panel>
        <p className="text-sm text-ink">Could not load projects. Please refresh.</p>
      </Panel>
    );
  }

  const page = result.page;
  const projects = page.rows as ProjectRow[];

  if (projects.length === 0) {
    return (
      <Panel title="All projects">
        <EmptyState
          title="No projects yet"
          body="You are not a member of any project. Ask a project manager to add you."
        />
      </Panel>
    );
  }

  return (
    <Panel
      title="All projects"
      subtitle={`${page.total} project${page.total === 1 ? "" : "s"} you can see`}
      padded={false}
    >
      <PagedDataTable
        label="Projects"
        paging={{ basePath: "/projects", params, page: page.page, size: page.size, total: page.total }}
        header={
          <DataTableHeader>
          <DataTableRow>
            <DataTableHead className="pl-6">Key</DataTableHead>
            <DataTableHead>Name</DataTableHead>
            <DataTableHead>Client</DataTableHead>
            <DataTableHead className="w-12 pr-6">
              <span className="sr-only">Open</span>
            </DataTableHead>
          </DataTableRow>
        </DataTableHeader>
        }
        rows={projects.map((project) => (
            <DataTableRow key={project.id} className="group">
              <DataTableCell className="pl-6">
                <Chip className="font-mono text-[11px]">{project.key}</Chip>
              </DataTableCell>
              <DataTableCell className="font-medium text-ink">
                <Link
                  href={`/projects/${project.id}`}
                  className="inline-flex items-center gap-2.5 underline-offset-4 hover:underline"
                >
                  <FolderIcon aria-hidden="true" className="size-4 text-ink-3" />
                  {project.name}
                </Link>
              </DataTableCell>
              <DataTableCell>{project.client_code}</DataTableCell>
              <DataTableCell className="pr-6 text-right">
                <Link
                  href={`/projects/${project.id}`}
                  aria-label={`Open ${project.name}`}
                  className="inline-grid size-7 place-items-center rounded-lg text-ink-3 transition-colors group-hover:text-ink hover:bg-control-hover hover:text-ink"
                >
                  <ChevronRightIcon aria-hidden="true" className="size-4" />
                </Link>
              </DataTableCell>
            </DataTableRow>
          ))}
      />
    </Panel>
  );
}

/** System admins create projects (RLS: projects_insert_sysadmin). Then they add a PM as admin. */
function NewProjectForm() {
  return (
    <Panel title="New project" subtitle="Create the project, then add a project manager as admin.">
      <ActionForm action={createProject} label="New project" className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[8rem_minmax(12rem,1fr)_minmax(10rem,14rem)_auto]">
        <Field label="Key">
          <Input
            name="key"
            required
            pattern="[A-Za-z][A-Za-z0-9]{1,9}"
            title="2–10 letters or digits, starting with a letter"
            maxLength={10}
            className="font-mono uppercase"
          />
        </Field>
        <Field label="Name">
          <Input name="name" required maxLength={120} />
        </Field>
        <Field label="Client code">
          <Input name="clientCode" required maxLength={40} />
        </Field>
        <SubmitButton className="w-full sm:w-auto">
          Create project
        </SubmitButton>
      </ActionForm>
    </Panel>
  );
}
