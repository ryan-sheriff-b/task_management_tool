// Demo seed for local development. Run with `pnpm seed` (Node 24 strips the types natively).
// Idempotent: reruns reuse existing users and upsert projects and memberships.
// Uses the service-role key, so it bypasses RLS. Run it only against local or staging databases.
// Keep this file self-contained, with erasable TypeScript only (no enums, namespaces or parameter properties).

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const DOMAIN = "standuphub.test";
const LIST_PAGE_SIZE = 200;

type GlobalRole = "user" | "system_admin";
type ProjectRole = "admin" | "member";

type SeedUser = { local: string; name: string; globalRole: GlobalRole };
type SeedProject = { key: string; name: string; clientCode: string };
type SeedMembership = { projectKey: string; local: string; role: ProjectRole };

const USERS: SeedUser[] = [
  { local: "admin", name: "System Admin", globalRole: "system_admin" },
  { local: "pm", name: "Priya PM", globalRole: "user" },
  { local: "lead1", name: "Lead One", globalRole: "user" },
  { local: "lead2", name: "Lead Two", globalRole: "user" },
  { local: "dev1", name: "Arun", globalRole: "user" },
  { local: "dev2", name: "Meera", globalRole: "user" },
  { local: "dev3", name: "Kiran", globalRole: "user" },
  { local: "dev4", name: "Sana", globalRole: "user" },
  { local: "dev5", name: "Vikram", globalRole: "user" },
  { local: "dev6", name: "Divya", globalRole: "user" },
];

const PROJECTS: SeedProject[] = [
  { key: "PAY", name: "Payments revamp", clientCode: "C-014" },
  { key: "RTL", name: "Retail portal", clientCode: "C-021" },
  { key: "SEC", name: "Secret client work", clientCode: "C-099" },
];

// PAY and RTL: PM is admin; leads and all six developers are members.
// SEC: only the system admin (admin) and dev6 (member). dev1 must not see SEC.
const MEMBERSHIPS: SeedMembership[] = [
  { projectKey: "PAY", local: "pm", role: "admin" },
  { projectKey: "PAY", local: "lead1", role: "member" },
  { projectKey: "PAY", local: "lead2", role: "member" },
  { projectKey: "PAY", local: "dev1", role: "member" },
  { projectKey: "PAY", local: "dev2", role: "member" },
  { projectKey: "PAY", local: "dev3", role: "member" },
  { projectKey: "PAY", local: "dev4", role: "member" },
  { projectKey: "PAY", local: "dev5", role: "member" },
  { projectKey: "PAY", local: "dev6", role: "member" },
  { projectKey: "RTL", local: "pm", role: "admin" },
  { projectKey: "RTL", local: "lead1", role: "member" },
  { projectKey: "RTL", local: "lead2", role: "member" },
  { projectKey: "RTL", local: "dev1", role: "member" },
  { projectKey: "RTL", local: "dev2", role: "member" },
  { projectKey: "RTL", local: "dev3", role: "member" },
  { projectKey: "RTL", local: "dev4", role: "member" },
  { projectKey: "RTL", local: "dev5", role: "member" },
  { projectKey: "RTL", local: "dev6", role: "member" },
  { projectKey: "SEC", local: "admin", role: "admin" },
  { projectKey: "SEC", local: "dev6", role: "member" },
];

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    // Name the variable only. Never print its value.
    throw new Error(`${name} is not set. Check .env.local.`);
  }
  return value;
}

/** Maps lower-cased email to auth user id for every existing auth user. */
async function listExistingUsers(admin: SupabaseClient): Promise<Map<string, string>> {
  const byEmail = new Map<string, string>();
  for (let page = 1; ; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: LIST_PAGE_SIZE });
    if (error) {
      throw new Error(`listUsers failed: ${error.message}`);
    }
    for (const user of data.users) {
      if (user.email) {
        byEmail.set(user.email.toLowerCase(), user.id);
      }
    }
    if (data.users.length < LIST_PAGE_SIZE) {
      break;
    }
  }
  return byEmail;
}

async function main(): Promise<void> {
  const url = requireEnv("NEXT_PUBLIC_SUPABASE_URL");
  const serviceRoleKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");

  const admin = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 0. Sign-up domain allow-list (checked by the before_user_created hook).
  // standuphub.test is for seeded demo users; add the company domain(s) via ALLOWED_EMAIL_DOMAINS.
  const domains = [
    "standuphub.test",
    ...(process.env.ALLOWED_EMAIL_DOMAINS ?? "")
      .split(",")
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean),
  ];
  const { error: settingsError } = await admin
    .from("app_settings")
    .update({ allowed_email_domains: [...new Set(domains)] })
    .eq("id", true);
  if (settingsError) {
    throw new Error(`app_settings update failed: ${settingsError.message}`);
  }
  console.log(`  allowed sign-up domains: ${[...new Set(domains)].join(", ")}`);

  // 1. Auth users and profiles.
  const existing = await listExistingUsers(admin);
  const userIds = new Map<string, string>(); // local part -> auth user id
  let created = 0;

  for (const seed of USERS) {
    const email = `${seed.local}@${DOMAIN}`;
    let userId = existing.get(email);
    let status = "existing";

    if (!userId) {
      const { data, error } = await admin.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: { full_name: seed.name },
      });
      if (error || !data.user) {
        throw new Error(`createUser failed for ${seed.local}: ${error?.message ?? "no user returned"}`);
      }
      userId = data.user.id;
      status = "created";
      created += 1;
    }
    userIds.set(seed.local, userId);

    // The auth trigger creates the profile. Upsert anyway so name and role are always correct on reruns.
    const { error: profileError } = await admin
      .from("profiles")
      .upsert(
        { id: userId, name: seed.name, email, global_role: seed.globalRole },
        { onConflict: "id" },
      );
    if (profileError) {
      throw new Error(`profile upsert failed for ${seed.local}: ${profileError.message}`);
    }

    console.log(`  user     ${email.padEnd(28)} ${seed.globalRole.padEnd(13)} ${status}`);
  }

  // 2. Projects, keyed on `key`.
  const { data: projectRows, error: projectError } = await admin
    .from("projects")
    .upsert(
      PROJECTS.map((p) => ({ key: p.key, name: p.name, client_code: p.clientCode })),
      { onConflict: "key" },
    )
    .select("id, key");
  if (projectError || !projectRows) {
    throw new Error(`project upsert failed: ${projectError?.message ?? "no rows returned"}`);
  }
  const projectIds = new Map<string, string>();
  for (const row of projectRows as Array<{ id: string; key: string }>) {
    projectIds.set(row.key, row.id);
  }
  for (const p of PROJECTS) {
    console.log(`  project  ${p.key.padEnd(4)} ${p.name} (${p.clientCode})`);
  }

  // 3. Memberships, keyed on (project_id, user_id).
  const memberRows = MEMBERSHIPS.map((m) => {
    const projectId = projectIds.get(m.projectKey);
    const userId = userIds.get(m.local);
    if (!projectId || !userId) {
      throw new Error(`membership refers to unknown project or user: ${m.projectKey} / ${m.local}`);
    }
    return { project_id: projectId, user_id: userId, project_role: m.role };
  });
  const { error: memberError } = await admin
    .from("project_members")
    .upsert(memberRows, { onConflict: "project_id,user_id" });
  if (memberError) {
    throw new Error(`membership upsert failed: ${memberError.message}`);
  }

  console.log("");
  console.log("Seed complete.");
  console.log(`  users:       ${USERS.length} (${created} created, ${USERS.length - created} existing)`);
  console.log(`  projects:    ${PROJECTS.length}`);
  console.log(`  memberships: ${MEMBERSHIPS.length}`);
  console.log("Dev sign-in: on /login, enter a seeded address. The link arrives in Mailpit at http://127.0.0.1:54324.");
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Seed failed: ${message}`);
  process.exitCode = 1;
});
