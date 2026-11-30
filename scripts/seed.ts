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

// One team, two leads (FR-TEAM-01/05). Each developer has exactly one lead (FR-TEAM-06).
const TEAM_NAME = "Delivery team";
const TEAM_LEADS = ["lead1", "lead2"];
const TEAM_MEMBERS: Array<{ local: string; lead: string }> = [
  { local: "dev1", lead: "lead1" },
  { local: "dev2", lead: "lead1" },
  { local: "dev3", lead: "lead1" },
  { local: "dev4", lead: "lead2" },
  { local: "dev5", lead: "lead2" },
  { local: "dev6", lead: "lead2" },
];

// Allocations from Monday of the current week (FR-TEAM-02).
// dev1 matches spec 8.2 (PAY 60 / RTL 40). dev2 is deliberately over-allocated (70 + 40 = 110%).
const ALLOCATIONS: Array<{ local: string; projectKey: string; percent: number }> = [
  { local: "dev1", projectKey: "PAY", percent: 60 },
  { local: "dev1", projectKey: "RTL", percent: 40 },
  { local: "dev2", projectKey: "PAY", percent: 70 },
  { local: "dev2", projectKey: "RTL", percent: 40 },
  { local: "dev3", projectKey: "PAY", percent: 100 },
  { local: "dev4", projectKey: "RTL", percent: 100 },
  { local: "dev5", projectKey: "PAY", percent: 50 },
  { local: "dev5", projectKey: "RTL", percent: 50 },
  { local: "dev6", projectKey: "SEC", percent: 50 },
  { local: "dev6", projectKey: "PAY", percent: 50 },
];

// Leave this week (FR-TEAM-03): dev1 has 1 full day (spec 8.2), dev3 has a half day.
const LEAVE: Array<{ local: string; weekdayOffset: number; portion: 0.5 | 1 }> = [
  { local: "dev1", weekdayOffset: 2, portion: 1 },
  { local: "dev3", weekdayOffset: 3, portion: 0.5 },
];

/** Monday of the current week (UTC calendar, midnight). */
function mondayOfThisWeek(): Date {
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const daysSinceMonday = (today.getUTCDay() + 6) % 7;
  today.setUTCDate(today.getUTCDate() - daysSinceMonday);
  return today;
}

function isoPlusDays(base: Date, days: number): string {
  const d = new Date(base);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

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

  // 4. Team, leads and members. Teams have no natural key, so look the team up by name.
  const idOf = (local: string): string => {
    const id = userIds.get(local);
    if (!id) throw new Error(`unknown seed user: ${local}`);
    return id;
  };

  const { data: teamRows, error: teamLookupError } = await admin
    .from("teams")
    .select("id")
    .eq("name", TEAM_NAME)
    .limit(1);
  if (teamLookupError) throw new Error(`team lookup failed: ${teamLookupError.message}`);
  let teamId = teamRows?.[0]?.id as string | undefined;
  if (!teamId) {
    const { data, error } = await admin.from("teams").insert({ name: TEAM_NAME }).select("id").single();
    if (error || !data) throw new Error(`team insert failed: ${error?.message ?? "no row returned"}`);
    teamId = data.id as string;
  }

  const { error: leadError } = await admin
    .from("team_leads")
    .upsert(TEAM_LEADS.map((local) => ({ team_id: teamId, user_id: idOf(local) })), {
      onConflict: "team_id,user_id",
    });
  if (leadError) throw new Error(`team lead upsert failed: ${leadError.message}`);

  const { error: teamMemberError } = await admin.from("team_members").upsert(
    TEAM_MEMBERS.map((m) => ({ team_id: teamId, user_id: idOf(m.local), lead_id: idOf(m.lead) })),
    { onConflict: "team_id,user_id" },
  );
  if (teamMemberError) throw new Error(`team member upsert failed: ${teamMemberError.message}`);
  console.log(`  team     ${TEAM_NAME}: ${TEAM_LEADS.length} leads, ${TEAM_MEMBERS.length} members`);

  // 5. Allocations: replace the seeded developers' allocations so reruns stay exact.
  const monday = mondayOfThisWeek();
  const allocatedIds = [...new Set(ALLOCATIONS.map((a) => idOf(a.local)))];
  const { error: allocationDeleteError } = await admin.from("allocations").delete().in("user_id", allocatedIds);
  if (allocationDeleteError) throw new Error(`allocation reset failed: ${allocationDeleteError.message}`);

  const { error: allocationError } = await admin.from("allocations").insert(
    ALLOCATIONS.map((a) => {
      const projectId = projectIds.get(a.projectKey);
      if (!projectId) throw new Error(`allocation refers to unknown project: ${a.projectKey}`);
      return { user_id: idOf(a.local), project_id: projectId, percent: a.percent, from_date: isoPlusDays(monday, 0) };
    }),
  );
  if (allocationError) throw new Error(`allocation insert failed: ${allocationError.message}`);
  console.log(`  allocations: ${ALLOCATIONS.length} (dev2 is over-allocated at 110% on purpose)`);

  // 6. Leave, keyed on (user_id, date).
  const { error: leaveError } = await admin.from("leave").upsert(
    LEAVE.map((l) => ({ user_id: idOf(l.local), date: isoPlusDays(monday, l.weekdayOffset), portion: l.portion })),
    { onConflict: "user_id,date" },
  );
  if (leaveError) throw new Error(`leave upsert failed: ${leaveError.message}`);
  console.log(`  leave:       ${LEAVE.length} entries this week`);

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
