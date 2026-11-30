import Link from "next/link";
import { ClipboardList, Palette, UserCog, UsersRound } from "lucide-react";
import { EmptyState } from "@/components/dash/empty-state";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";
import { buttonVariants } from "@/components/ui/button";
import { requireSysadmin } from "@/lib/auth/guards";

export default async function AdminPage() {
  await requireSysadmin();

  return (
    <>
      <PageHeader
        title="Administration"
        subtitle="Users, roles, teams and the audit log."
        actions={
          <Link href="/admin/design" className={buttonVariants({ variant: "outline", size: "sm" })}>
            <Palette aria-hidden="true" />
            Design system
          </Link>
        }
      />

      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        <Panel title="Users & roles" subtitle="Global roles and project memberships">
          <EmptyState
            icon={<UserCog />}
            title="Arrives in block 2"
            body="Create and deactivate users, and set global and project roles."
          />
        </Panel>
        <Panel title="Teams & leads" subtitle="Team membership and standup leads">
          <EmptyState
            icon={<UsersRound />}
            title="Arrives in block 2"
            body="Group people into teams and choose a standup lead for each."
          />
        </Panel>
        <Panel title="Audit log" subtitle="Who changed what, and when">
          <EmptyState
            icon={<ClipboardList />}
            title="Arrives in block 2"
            body="Sign-ins, role changes and settings edits are recorded here."
          />
        </Panel>
      </div>
    </>
  );
}
