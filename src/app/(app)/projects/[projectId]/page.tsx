import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { ArrowLeft, Ban, Clock, Hourglass, ListChecks } from "lucide-react";
import { z } from "zod";
import { Avatar } from "@/components/dash/avatar";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";
import { Chip, Pill } from "@/components/dash/pill";
import { StatTile } from "@/components/dash/stat-tile";
import { buttonVariants } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";

const PLACEHOLDER_META = "Available in block 3";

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
    .select("id, key, name, client_code, default_estimate_h, stale_days")
    .eq("id", parsedId.data)
    .maybeSingle();

  if (error) {
    console.error("[projects] detail query failed", { code: error.code });
    return (
      <>
        <PageHeader title="Project" />
        <p role="alert" className="tone-critical tint rounded-[10px] p-3 text-[13px] text-ink">
          Could not load this project. Please refresh.
        </p>
      </>
    );
  }

  if (!data) {
    forbidden();
  }

  const project = data;

  // Team list. Profile names can be hidden by RLS for some members, so each field is optional.
  const membersResult = await supabase
    .from("project_members")
    .select("user_id, project_role, profiles(name, email)")
    .eq("project_id", project.id);

  if (membersResult.error) {
    console.error("[projects] members query failed", { code: membersResult.error.code });
  }

  const members = (membersResult.error ? [] : membersResult.data)
    .map((m) => ({
      userId: m.user_id,
      role: m.project_role,
      name: m.profiles?.name?.trim() || "Unknown member",
      email: m.profiles?.email ?? "",
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <>
      <Link
        href="/projects"
        className="inline-flex w-fit items-center gap-1.5 text-[13px] text-ink-3 underline-offset-4 hover:text-ink hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="size-3.5" />
        Back to projects
      </Link>

      <PageHeader
        eyebrow={project.client_code}
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            {project.name}
            <Chip className="font-mono text-[11px]">{project.key}</Chip>
          </span>
        }
        subtitle="Items, stages and settings arrive in blocks 2 and 3."
        actions={
          <button type="button" disabled className={buttonVariants({ variant: "outline", size: "sm" })}>
            New item
          </button>
        }
      />

      <section aria-label="Project figures" className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Open items" icon={<ListChecks />} value="—" meta={PLACEHOLDER_META} />
        <StatTile label="Remaining hours" icon={<Clock />} value="—" meta={PLACEHOLDER_META} />
        <StatTile label="Stale items" icon={<Hourglass />} value="—" meta={PLACEHOLDER_META} />
        <StatTile label="Blocked" icon={<Ban />} value="—" meta={PLACEHOLDER_META} />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Team on this project" subtitle={`${members.length} ${members.length === 1 ? "member" : "members"}`}>
          {membersResult.error ? (
            <p role="alert" className="tone-critical tint rounded-[10px] p-3 text-[13px] text-ink">
              Could not load the team. Please refresh.
            </p>
          ) : members.length === 0 ? (
            <p className="text-[13px] text-ink-3">No members yet.</p>
          ) : (
            <ul className="flex flex-col">
              {members.map((member) => (
                <li
                  key={member.userId}
                  className="flex items-center gap-3 border-b border-border py-3 first:pt-0 last:border-b-0 last:pb-0"
                >
                  <Avatar name={member.name} size="md" />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium text-ink">{member.name}</span>
                    {member.email ? <span className="truncate text-xs text-ink-3">{member.email}</span> : null}
                  </div>
                  {member.role === "admin" ? (
                    <Pill tone="info">PM</Pill>
                  ) : (
                    <Pill tone="muted">Member</Pill>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Settings" subtitle="Read-only. Editing arrives in block 2.">
          <dl className="flex flex-col">
            <SettingRow label="Default estimate" value={`${project.default_estimate_h} h`} />
            <SettingRow label="Stale threshold" value={`${project.stale_days} working days`} />
            <SettingRow label="Client code" value={project.client_code} />
          </dl>
        </Panel>
      </div>
    </>
  );
}

function SettingRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border py-3 first:pt-0 last:border-b-0 last:pb-0">
      <dt className="text-[13px] text-ink-3">{label}</dt>
      <dd className="num text-sm font-medium text-ink">{value}</dd>
    </div>
  );
}
