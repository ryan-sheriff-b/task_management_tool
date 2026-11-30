import { requireSysadmin } from "@/lib/auth/guards";

export default async function AdminPage() {
  await requireSysadmin();

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-5xl font-semibold tracking-tight">Admin</h1>
      <p className="text-lg text-muted-foreground">
        Users, roles, teams and the audit log arrive in block 2.
      </p>
    </section>
  );
}
