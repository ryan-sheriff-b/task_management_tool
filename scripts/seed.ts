// Demo seed for local development. Run with `pnpm seed` (Node 24 strips the types natively).
// Idempotent: reruns reuse existing users, upsert projects and memberships, and replace the
// seeded rows (team, team membership, allocations, leave, non-project time) with fresh copies.
// Uses the service-role key, so it bypasses RLS. Run it only against local or staging databases.
// Keep this file self-contained, with erasable TypeScript only (no enums, namespaces or parameter properties).

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const DOMAIN = "standuphub.test";
const LIST_PAGE_SIZE = 200;
const TIME_ZONE = "Asia/Kolkata";

type GlobalRole = "user" | "system_admin";
type ProjectRole = "admin" | "member";

type SeedUser = { local: string; name: string; globalRole: GlobalRole };
type SeedProject = { key: string; name: string; clientCode: string };
type SeedMembership = { projectKey: string; local: string; role: ProjectRole };
type SeedTeamMember = { local: string; lead: string | null };
type SeedAllocation = { local: string; projectKey: string; percent: number };
type SeedLeave = { local: string; dayOffset: number; portion: number };
type SeedNonProjectTime = { local: string; weekday: number; category: string; hours: number };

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

const TEAM = {
  name: "Integration Team",
  standupTime: "10:00",
  timeboxMin: 15,
  timezone: TIME_ZONE,
};

const TEAM_LEADS = ["lead1", "lead2"];

// dev1-dev3 report to lead1, dev4-dev6 to lead2. The leads are members with no lead of their own.
const TEAM_MEMBERS: SeedTeamMember[] = [
  { local: "lead1", lead: null },
  { local: "lead2", lead: null },
  { local: "dev1", lead: "lead1" },
  { local: "dev2", lead: "lead1" },
  { local: "dev3", lead: "lead1" },
  { local: "dev4", lead: "lead2" },
  { local: "dev5", lead: "lead2" },
  { local: "dev6", lead: "lead2" },
];

// Allocations start on the Monday of the current week and have no end date.
// dev6 is deliberately at 120% (SEC 70 + PAY 50) to exercise the over-allocation flag.
const ALLOCATIONS: SeedAllocation[] = [
  { local: "dev1", projectKey: "PAY", percent: 60 },
  { local: "dev1", projectKey: "RTL", percent: 40 },
  { local: "dev2", projectKey: "PAY", percent: 100 },
  { local: "dev3", projectKey: "RTL", percent: 80 },
  { local: "dev4", projectKey: "PAY", percent: 50 },
  { local: "dev4", projectKey: "RTL", percent: 50 },
  { local: "dev5", projectKey: "RTL", percent: 100 },
  { local: "dev6", projectKey: "SEC", percent: 70 },
  { local: "dev6", projectKey: "PAY", percent: 50 },
  { local: "lead1", projectKey: "PAY", percent: 50 },
  { local: "lead2", projectKey: "RTL", percent: 50 },
];

// dayOffset is counted from the Monday of the current week (2 = Wednesday, 3 = Thursday).
const LEAVE: SeedLeave[] = [
  { local: "dev1", dayOffset: 2, portion: 1 },
  { local: "dev2", dayOffset: 3, portion: 0.5 },
];

// weekday uses ISO numbering (1 = Monday ... 5 = Friday).
const NON_PROJECT_TIME: SeedNonProjectTime[] = [
  { local: "dev3", weekday: 5, category: "training", hours: 2 },
];

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    // Name the variable only. Never print its value.
    throw new Error(`${name} is not set. Check .env.local.`);
  }
  return value;
}

function parseDomains(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
}

function todayIn(timeZone: string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function mondayOf(isoDate: string): string {
  const dayOfWeek = new Date(`${isoDate}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(isoDate, -((dayOfWeek + 6) % 7));
}

function fail(context: string, error: { message: string } | null): never {
  throw new Error(`${context}: ${error?.message ?? "no rows returned"}`);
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
  const companyDomains = parseDomains(process.env.ALLOWED_EMAIL_DOMAINS);
  const domains = [...new Set([DOMAIN, ...companyDomains])];
  const { error: settingsError } = await admin
    .from("app_settings")
    .update({ allowed_email_domains: domains })
    .eq("id", true);
  if (settingsError) {
    throw new Error(`app_settings update failed: ${settingsError.message}`);
  }
  console.log(`  allowed sign-up domains: ${domains.join(", ")}`);

  // 1. Auth users and profiles.
  const existing = await listExistingUsers(admin);
  const userIds = new Map<string, string>(); // local part -> auth user id
  const demoIds = new Set<string>();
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
    demoIds.add(userId);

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

  // 4. Integration Team. Found by name (teams have no unique key), then its membership is replaced.
  const { data: teamFound, error: teamFindError } = await admin
    .from("teams")
    .select("id")
    .eq("name", TEAM.name)
    .order("created_at", { ascending: true })
    .limit(1);
  if (teamFindError) fail("team lookup failed", teamFindError);

  let teamId: string | undefined = (teamFound as Array<{ id: string }> | null)?.[0]?.id;
  const teamFields = {
    standup_time: TEAM.standupTime,
    timebox_min: TEAM.timeboxMin,
    timezone: TEAM.timezone,
  };
  if (teamId) {
    const { error } = await admin.from("teams").update(teamFields).eq("id", teamId);
    if (error) fail("team update failed", error);
  } else {
    const { data, error } = await admin
      .from("teams")
      .insert({ name: TEAM.name, ...teamFields })
      .select("id");
    if (error) fail("team insert failed", error);
    teamId = (data as Array<{ id: string }> | null)?.[0]?.id;
    if (!teamId) fail("team insert failed", null);
  }

  // Promoted real users (step 7) are leads too, so the team is decided before the leads are written.
  // Pick them up first so the lead rows are written once, in dependency order.
  const profiles = await admin.from("profiles").select("id, email");
  if (profiles.error) fail("profile lookup failed", profiles.error);
  const companyProfiles = ((profiles.data ?? []) as Array<{ id: string; email: string }>).filter(
    (p) => {
      const domain = p.email.toLowerCase().split("@").pop() ?? "";
      return companyDomains.includes(domain) && !demoIds.has(p.id);
    },
  );

  const leadIds = [
    ...TEAM_LEADS.map((local) => userIds.get(local) ?? ""),
    ...companyProfiles.map((p) => p.id),
  ];
  const teamMemberRows = TEAM_MEMBERS.map((m) => {
    const userId = userIds.get(m.local);
    if (!userId) throw new Error(`team member refers to unknown user: ${m.local}`);
    const leadId = m.lead === null ? null : userIds.get(m.lead);
    if (m.lead !== null && !leadId) throw new Error(`team member ${m.local} refers to unknown lead ${m.lead}`);
    return { team_id: teamId, user_id: userId, lead_id: leadId };
  });

  // Order matters: members point at leads, so clear members first, then leads, then insert leads, then members.
  const { error: clearMembersError } = await admin.from("team_members").delete().eq("team_id", teamId);
  if (clearMembersError) fail("team member reset failed", clearMembersError);
  const { error: clearLeadsError } = await admin.from("team_leads").delete().eq("team_id", teamId);
  if (clearLeadsError) fail("team lead reset failed", clearLeadsError);
  const { error: leadsError } = await admin
    .from("team_leads")
    .insert([...new Set(leadIds)].map((userId) => ({ team_id: teamId, user_id: userId })));
  if (leadsError) fail("team lead insert failed", leadsError);
  const { error: teamMembersError } = await admin.from("team_members").insert(teamMemberRows);
  if (teamMembersError) fail("team member insert failed", teamMembersError);

  // 5. Allocations, leave and non-project time for the demo users. Replaced wholesale on each run.
  const monday = mondayOf(todayIn(TIME_ZONE));
  const demoUserIds = [...demoIds];

  const { error: clearAllocError } = await admin.from("allocations").delete().in("user_id", demoUserIds);
  if (clearAllocError) fail("allocation reset failed", clearAllocError);
  const allocationRows = ALLOCATIONS.map((a) => {
    const userId = userIds.get(a.local);
    const projectId = projectIds.get(a.projectKey);
    if (!userId || !projectId) throw new Error(`allocation refers to unknown user or project: ${a.local} / ${a.projectKey}`);
    return { user_id: userId, project_id: projectId, percent: a.percent, from_date: monday, to_date: null };
  });
  const { error: allocError } = await admin.from("allocations").insert(allocationRows);
  if (allocError) fail("allocation insert failed", allocError);

  const { error: clearLeaveError } = await admin.from("leave").delete().in("user_id", demoUserIds);
  if (clearLeaveError) fail("leave reset failed", clearLeaveError);
  const leaveRows = LEAVE.map((l) => {
    const userId = userIds.get(l.local);
    if (!userId) throw new Error(`leave refers to unknown user: ${l.local}`);
    return { user_id: userId, date: addDays(monday, l.dayOffset), portion: l.portion };
  });
  const { error: leaveError } = await admin.from("leave").insert(leaveRows);
  if (leaveError) fail("leave insert failed", leaveError);

  const { error: clearNpError } = await admin.from("non_project_time").delete().in("user_id", demoUserIds);
  if (clearNpError) fail("non-project time reset failed", clearNpError);
  const npRows = NON_PROJECT_TIME.map((n) => {
    const userId = userIds.get(n.local);
    if (!userId) throw new Error(`non-project time refers to unknown user: ${n.local}`);
    return { user_id: userId, date: null, weekday: n.weekday, category: n.category, hours: n.hours };
  });
  const { error: npError } = await admin.from("non_project_time").insert(npRows);
  if (npError) fail("non-project time insert failed", npError);

  // 6. Promote real company users (signed in with Google) to system admin, project admin and lead.
  // Their profile exists only after their first sign-in, so this may find nobody on a fresh database.
  const promoted = companyProfiles;
  for (const p of promoted) {
    const { error: roleError } = await admin.from("profiles").update({ global_role: "system_admin" }).eq("id", p.id);
    if (roleError) fail(`promotion failed for ${p.email}`, roleError);
    for (const key of ["PAY", "RTL"]) {
      const projectId = projectIds.get(key);
      if (!projectId) throw new Error(`project ${key} missing`);
      const { error: adminError } = await admin
        .from("project_members")
        .upsert(
          { project_id: projectId, user_id: p.id, project_role: "admin" },
          { onConflict: "project_id,user_id" },
        );
      if (adminError) fail(`project admin grant failed for ${p.email}`, adminError);
    }
  }

  // 7. Summary. Ids and keys are never printed.
  const byKeyOf = (local: string) => {
    const seed = TEAM_MEMBERS.find((m) => m.local === local);
    return seed ? seed : null;
  };
  const summary = USERS.map((u) => {
    const pct = (key: string) =>
      ALLOCATIONS.filter((a) => a.local === u.local && a.projectKey === key).reduce((s, a) => s + a.percent, 0);
    const total = ALLOCATIONS.filter((a) => a.local === u.local).reduce((s, a) => s + a.percent, 0);
    const leaveText = LEAVE.filter((l) => l.local === u.local)
      .map((l) => `${weekdayShort(addDays(monday, l.dayOffset))} ${l.portion === 1 ? "full" : "half"}`)
      .join(", ");
    const npText = NON_PROJECT_TIME.filter((n) => n.local === u.local)
      .map((n) => `${weekdayShort(addDays(monday, n.weekday - 1))} ${n.hours}h ${n.category}`)
      .join(", ");
    const member = byKeyOf(u.local);
    return {
      user: u.local,
      role: u.globalRole === "system_admin" ? "sysadmin" : "user",
      team: member ? "Integration" : "",
      lead: member?.lead ?? (TEAM_LEADS.includes(u.local) ? "(lead)" : ""),
      PAY: pct("PAY") || "",
      RTL: pct("RTL") || "",
      SEC: pct("SEC") || "",
      total: total ? `${total}%${total > 100 ? " OVER" : ""}` : "",
      leave: leaveText,
      nonProject: npText,
    };
  });

  console.log("");
  console.log(`Integration Team: standup ${TEAM.standupTime}, timebox ${TEAM.timeboxMin} min, ${TEAM.timezone}.`);
  console.log(`  week of ${monday} (Monday). Leads: ${leadIds.length} (${TEAM_LEADS.join(", ")}${promoted.length ? " + promoted" : ""}).`);
  console.table(summary);

  if (promoted.length === 0) {
    const domainText = companyDomains.length ? companyDomains.join(", ") : "(none set)";
    console.log(`Promotion: no profile yet for company domain(s) ${domainText}. Sign in with Google, then rerun pnpm seed.`);
  } else {
    console.log("Promoted to system admin, project admin (PAY, RTL) and Integration Team lead:");
    for (const p of promoted) {
      console.log(`  ${p.email}`);
    }
  }

  console.log("");
  console.log("Seed complete.");
  console.log(`  users:       ${USERS.length} (${created} created, ${USERS.length - created} existing)`);
  console.log(`  projects:    ${PROJECTS.length}`);
  console.log(`  memberships: ${MEMBERSHIPS.length}`);
  console.log(`  allocations: ${allocationRows.length}, leave: ${leaveRows.length}, non-project time: ${npRows.length}`);
  console.log("Dev sign-in: on /login, enter a seeded address. The link arrives in Mailpit at http://127.0.0.1:54324.");
}

function weekdayShort(isoDate: string): string {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" });
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Seed failed: ${message}`);
  process.exitCode = 1;
});
