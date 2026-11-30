import Link from "next/link";
import { format } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { ActionForm } from "@/components/action-form";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireSysadmin } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";
import { setGlobalRole } from "./actions";

// Admin (FR-TEAM-01 users and roles, NFR-06 audit log). Teams are managed under /teams.
// RLS: system admins see every profile; audit_log is readable by system admins only.

const AUDIT_LIMIT = 50;

export default async function AdminPage() {
  const profile = await requireSysadmin();
  const supabase = await createClient();

  const [usersResult, auditResult] = await Promise.all([
    supabase.from("profiles").select("id, name, email, global_role").order("name"),
    supabase
      .from("audit_log")
      .select("id, actor_id, action, entity, entity_id, at")
      .order("at", { ascending: false })
      .limit(AUDIT_LIMIT),
  ]);

  if (usersResult.error || auditResult.error) {
    console.error("[admin] load failed", {
      usersCode: usersResult.error?.code,
      auditCode: auditResult.error?.code,
    });
    return <p className="text-lg text-destructive">Could not load the admin page. Please refresh.</p>;
  }

  const users = usersResult.data ?? [];
  const audit = auditResult.data ?? [];
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  const formatAt = (at: string) => format(new TZDate(at, profile.timezone), "d MMM yyyy, HH:mm");

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-2">
        <h1 className="text-5xl font-semibold tracking-tight">Admin</h1>
        <p className="text-lg text-muted-foreground">
          Users and roles, and the audit log. Manage teams and leads on the{" "}
          <Link href="/teams" className="underline underline-offset-4">
            Teams
          </Link>{" "}
          page and projects on the{" "}
          <Link href="/projects" className="underline underline-offset-4">
            Projects
          </Link>{" "}
          page.
        </p>
      </div>

      <section className="flex flex-col gap-4">
        <h2 className="text-3xl font-semibold tracking-tight">Users</h2>
        <Table className="text-lg">
          <TableHeader>
            <TableRow>
              <TableHead className="text-base">Name</TableHead>
              <TableHead className="text-base">Email</TableHead>
              <TableHead className="text-base">Role</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((user) => (
              <TableRow key={user.id}>
                <TableCell className="font-medium">{user.name}</TableCell>
                <TableCell>{user.email}</TableCell>
                <TableCell>
                  {user.id === profile.id ? (
                    <span>System admin (you)</span>
                  ) : (
                    <ActionForm
                      action={setGlobalRole}
                      label={`Role for ${user.name}`}
                      className="flex flex-wrap items-center gap-2"
                    >
                      <input type="hidden" name="userId" value={user.id} />
                      <NativeSelect name="role" defaultValue={user.global_role} aria-label={`Role for ${user.name}`}>
                        <option value="user">User</option>
                        <option value="system_admin">System admin</option>
                      </NativeSelect>
                      <Button type="submit" variant="outline" className="h-10 text-base">
                        Save
                      </Button>
                    </ActionForm>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <Separator />

      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-3xl font-semibold tracking-tight">Audit log</h2>
          <p className="text-lg text-muted-foreground">
            The latest {AUDIT_LIMIT} entries. Rows are written by the database and cannot be edited.
          </p>
        </div>
        {audit.length === 0 ? (
          <p className="text-lg text-muted-foreground">No entries yet.</p>
        ) : (
          <Table className="text-lg">
            <TableHeader>
              <TableRow>
                <TableHead className="text-base">When</TableHead>
                <TableHead className="text-base">Who</TableHead>
                <TableHead className="text-base">Action</TableHead>
                <TableHead className="text-base">Entity</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {audit.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{formatAt(row.at)}</TableCell>
                  <TableCell>{row.actor_id ? (nameOf.get(row.actor_id) ?? "Unknown") : "System"}</TableCell>
                  <TableCell>{row.action}</TableCell>
                  <TableCell className="font-mono text-base">
                    {row.entity}
                    {row.entity_id ? ` · ${row.entity_id}` : ""}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}
