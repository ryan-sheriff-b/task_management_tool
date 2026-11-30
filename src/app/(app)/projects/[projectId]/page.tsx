import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

type ProjectRow = { id: string; key: string; name: string; client_code: string };

export default function ProjectPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  return <ProjectDetail params={params} />;
}

async function ProjectDetail({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;

  const parsedId = z.uuid().safeParse(projectId);
  if (!parsedId.success) {
    notFound();
  }

  const supabase = await createClient();
  // RLS returns no row for a project the caller cannot see, so a missing row means no access.
  const { data, error } = await supabase
    .from("projects")
    .select("id, key, name, client_code")
    .eq("id", parsedId.data)
    .maybeSingle();

  if (error) {
    console.error("[projects] detail query failed", { code: error.code });
    return <p className="text-lg text-destructive">Could not load this project. Please refresh.</p>;
  }

  if (!data) {
    forbidden();
  }

  const project = data as ProjectRow;

  return (
    <section className="flex flex-col gap-6">
      <Link href="/projects" className="text-lg underline-offset-4 hover:underline">
        Back to projects
      </Link>
      <div className="flex flex-col gap-2">
        <p className="font-mono text-xl text-muted-foreground">{project.key}</p>
        <h1 className="text-5xl font-semibold tracking-tight">{project.name}</h1>
        <p className="text-2xl">Client {project.client_code}</p>
      </div>
      <p className="text-lg text-muted-foreground">
        Settings, members, items and stages arrive in blocks 2 and 3.
      </p>
    </section>
  );
}
