import Link from "next/link";
import { PagedDataTable } from "@/components/dash/paged-data-table";
import { ChevronRightIcon, FolderIcon } from "lucide-react";
import { DataTableCell, DataTableHead, DataTableHeader, DataTableRow } from "@/components/dash/data-table";
import { Chip, Pill } from "@/components/dash/pill";
import { EmptyState } from "@/components/dash/empty-state";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";
import { createClient } from "@/lib/supabase/server";
import { NewProjectDrawer } from "./new-project-drawer";
import { flatParams } from "@/components/dash/pager";
import { fetchPage } from "@/lib/data/paging";
import { parsePageRequest } from "@/lib/domain/paging";
import { getProfile } from "@/lib/auth/guards";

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
      <PageHeader title="Projects" subtitle="Projects you can see." actions={isSysadmin ? <NewProjectDrawer /> : undefined} />
      <ProjectList params={params} archived={params.view === "archived"} />
    </div>
  );
}

/** Active / Archived switch (`?view=archived`); keeps no paging params so each view starts at page 1. */
function ViewTabs({ archived }: { archived: boolean }) {
  const tab = (active: boolean, href: string, label: string) => (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={
        active
          ? "rounded-[6px] bg-card px-2.5 py-1 font-medium text-ink shadow-sm"
          : "rounded-[6px] px-2.5 py-1 font-medium text-ink-3 hover:text-ink-2"
      }
    >
      {label}
    </Link>
  );
  return (
    <nav aria-label="Project status" className="inline-flex rounded-[8px] border border-border bg-control p-0.5 text-xs">
      {tab(!archived, "/projects", "Active")}
      {tab(archived, "/projects?view=archived", "Archived")}
    </nav>
  );
}

async function ProjectList({ params, archived }: { params: Record<string, string>; archived: boolean }) {
  const supabase = await createClient();
  // RLS limits this to projects the caller is a member of (or every project for a system admin).
  // Archived projects (migration 0023) are listed separately. Server-side pagination.
  const result = await fetchPage(parsePageRequest(params.page, params.size), (from, to) => {
    const query = supabase.from("projects").select("id, key, name, client_code", { count: "exact" });
    return (archived ? query.not("archived_at", "is", null) : query.is("archived_at", null))
      .order("name")
      .order("id")
      .range(from, to);
  });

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

  const title = archived ? "Archived projects" : "Active projects";
  if (projects.length === 0) {
    return (
      <Panel title={title} actions={<ViewTabs archived={archived} />}>
        {archived ? (
          <EmptyState title="No archived projects" body="Archived projects are read-only and appear here." />
        ) : (
          <EmptyState
            title="No projects yet"
            body="You are not a member of any active project. Ask a project lead to add you."
          />
        )}
      </Panel>
    );
  }

  return (
    <Panel
      title={title}
      subtitle={
        archived
          ? `${page.total} archived project${page.total === 1 ? "" : "s"} · read-only, history kept`
          : `${page.total} project${page.total === 1 ? "" : "s"} you can see`
      }
      actions={<ViewTabs archived={archived} />}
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
                {archived ? (
                  <Pill tone="neutral" className="ml-2">
                    Archived
                  </Pill>
                ) : null}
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

/** System admins create projects (RLS: projects_insert_sysadmin). Then they add a project lead. */
