import Link from "next/link";
import { ChevronRightIcon } from "lucide-react";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";

type ProjectRow = { id: string; key: string; name: string; client_code: string };

export default function ProjectsPage() {
  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-5xl font-semibold tracking-tight">Projects</h1>
        <p className="text-lg text-muted-foreground">Projects you can see.</p>
      </div>
      <ProjectList />
    </section>
  );
}

async function ProjectList() {
  const supabase = await createClient();
  // RLS limits this to projects the caller is a member of (or every project for a system admin).
  const { data, error } = await supabase
    .from("projects")
    .select("id, key, name, client_code")
    .order("name");

  if (error) {
    console.error("[projects] list query failed", { code: error.code });
    return <p className="text-lg text-destructive">Could not load projects. Please refresh.</p>;
  }

  const projects = (data ?? []) as ProjectRow[];

  if (projects.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-2xl">No projects yet</CardTitle>
          <CardDescription className="text-lg">
            You are not a member of any project. Ask a project manager to add you.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Table className="text-lg">
      <TableHeader>
        <TableRow>
          <TableHead className="text-base">Key</TableHead>
          <TableHead className="text-base">Name</TableHead>
          <TableHead className="text-base">Client</TableHead>
          <TableHead className="w-12" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {projects.map((project) => (
          <TableRow key={project.id}>
            <TableCell className="font-mono">{project.key}</TableCell>
            <TableCell className="font-medium">
              <Link href={`/projects/${project.id}`} className="underline-offset-4 hover:underline">
                {project.name}
              </Link>
            </TableCell>
            <TableCell>{project.client_code}</TableCell>
            <TableCell>
              <Link href={`/projects/${project.id}`} aria-label={`Open ${project.name}`}>
                <ChevronRightIcon className="size-6" />
              </Link>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
