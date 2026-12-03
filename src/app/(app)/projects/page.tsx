import Link from "next/link";
import { PagedDataTable } from "@/components/dash/paged-data-table";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRightIcon, FolderIcon } from "lucide-react";
import { DataTableCell, DataTableHead, DataTableHeader, DataTableRow } from "@/components/dash/data-table";
import { Chip, Pill } from "@/components/dash/pill";
import { EmptyState } from "@/components/dash/empty-state";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";
import { createClient } from "@/lib/supabase/server";
import { NewProjectDrawer } from "./new-project-drawer";
import { ProjectSearch } from "./project-search";
import {
  PROJECT_SORT_DB_COLUMN,
  nextSort,
  parseProjectListQuery,
  projectSearchFilter,
  type ProjectListQuery,
  type ProjectSortColumn,
} from "@/lib/domain/project-search";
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
  const query = parseProjectListQuery(params.q, params.sort, params.dir);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Projects"
        subtitle="Projects you can see."
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <ProjectSearch initial={query.q} />
            {isSysadmin ? <NewProjectDrawer /> : null}
          </div>
        }
      />
      <ProjectList params={params} query={query} archived={params.view === "archived"} />
    </div>
  );
}

/**
 * Active / Archived switch (`?view=archived`). Keeps the search and sort, drops paging so each
 * view starts at page 1.
 */
function ViewTabs({ archived, query }: { archived: boolean; query: ProjectListQuery }) {
  const hrefFor = (view: "active" | "archived") => {
    const q = new URLSearchParams();
    if (view === "archived") q.set("view", "archived");
    if (query.q) q.set("q", query.q);
    if (query.sort !== "name" || query.dir !== "asc") {
      q.set("sort", query.sort);
      q.set("dir", query.dir);
    }
    const s = q.toString();
    return s ? `/projects?${s}` : "/projects";
  };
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
      {tab(!archived, hrefFor("active"), "Active")}
      {tab(archived, hrefFor("archived"), "Archived")}
    </nav>
  );
}

async function ProjectList({
  params,
  query,
  archived,
}: {
  params: Record<string, string>;
  query: ProjectListQuery;
  archived: boolean;
}) {
  const supabase = await createClient();
  // RLS limits this to projects the caller is a member of (or every project for a system admin).
  // Archived projects (migration 0023) are listed separately. Search (key, name or client contains
  // the text), sort and paging all run in the database.
  const filter = projectSearchFilter(query.q);
  const result = await fetchPage(parsePageRequest(params.page, params.size), (from, to) => {
    let q = supabase.from("projects").select("id, key, name, client_code", { count: "exact" });
    q = archived ? q.not("archived_at", "is", null) : q.is("archived_at", null);
    if (filter) q = q.or(filter);
    return q
      .order(PROJECT_SORT_DB_COLUMN[query.sort], { ascending: query.dir === "asc" })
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

  if (projects.length === 0 && query.q) {
    return (
      <Panel title={title} actions={<ViewTabs archived={archived} query={query} />}>
        <EmptyState title={`No projects match “${query.q}”`} body="Try part of the key, the project name or the client code." />
      </Panel>
    );
  }

  if (projects.length === 0) {
    return (
      <Panel title={title} actions={<ViewTabs archived={archived} query={query} />}>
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
        query.q
          ? `${page.total} ${archived ? "archived " : ""}project${page.total === 1 ? "" : "s"} matching “${query.q}”`
          : archived
            ? `${page.total} archived project${page.total === 1 ? "" : "s"} · read-only, history kept`
            : `${page.total} project${page.total === 1 ? "" : "s"} you can see`
      }
      actions={<ViewTabs archived={archived} query={query} />}
      padded={false}
    >
      <PagedDataTable
        label="Projects"
        paging={{ basePath: "/projects", params, page: page.page, size: page.size, total: page.total }}
        header={
          <DataTableHeader>
          <DataTableRow>
            <DataTableHead className="pl-6" aria-sort={ariaSort(query, "key")}>
              <SortLink query={query} params={params} column="key" label="Key" />
            </DataTableHead>
            <DataTableHead aria-sort={ariaSort(query, "name")}>
              <SortLink query={query} params={params} column="name" label="Name" />
            </DataTableHead>
            <DataTableHead aria-sort={ariaSort(query, "client")}>
              <SortLink query={query} params={params} column="client" label="Client" />
            </DataTableHead>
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

function ariaSort(query: ProjectListQuery, column: ProjectSortColumn): "ascending" | "descending" | "none" {
  return query.sort === column ? (query.dir === "asc" ? "ascending" : "descending") : "none";
}

/** Column header that sorts by that column in the database: A→Z first, click again for Z→A. */
function SortLink({
  query,
  params,
  column,
  label,
}: {
  query: ProjectListQuery;
  params: Record<string, string>;
  column: ProjectSortColumn;
  label: string;
}) {
  const dir = nextSort(query, column);
  const q = new URLSearchParams(params);
  q.delete("page");
  q.set("sort", column);
  q.set("dir", dir);
  const active = query.sort === column;
  const Icon = !active ? ArrowUpDown : query.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <Link
      href={`/projects?${q.toString()}`}
      scroll={false}
      className={`-mx-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors hover:bg-control-hover hover:text-ink ${active ? "text-ink" : ""}`}
      aria-label={`Sort by ${label}, ${dir === "asc" ? "A to Z" : "Z to A"}`}
    >
      {label}
      <Icon aria-hidden="true" className={`size-3 ${active ? "text-ink" : "text-ink-3 opacity-60"}`} />
    </Link>
  );
}

/** System admins create projects (RLS: projects_insert_sysadmin). Then they add a project lead. */
