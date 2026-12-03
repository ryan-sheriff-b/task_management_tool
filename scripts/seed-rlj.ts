// Demo seed: "RL x Jira Integration" (RLJ) – a fully populated project for trying every screen.
// Run AFTER `pnpm seed` (which creates PAY/RTL/SEC and the sign-up domain): `pnpm seed:rlj`.
// Re-runnable: each run deletes and rebuilds the RLJ project, its two demo invitations and the
// RLJ people's leave, non-project time and daily updates. Other data is untouched.
// People are organised by project (no teams): "lead" = project admin.
// Uses the service-role key (bypasses RLS; migration 0009 lets it keep historical timestamps).
// Local or staging only. Self-contained, erasable TypeScript only (Node strips the types).
//
// What it shows (today = the day you run it, Asia/Kolkata):
//   Project page   phase pipeline with To do / In progress / Done per phase, stale/overdue/
//                  no-estimate/blocked flags, tasks completed in the last 30 days (+1 older),
//                  planned hours by member from tasks
//   Item panel     full history: created, phase moves, started, completed, reassign, effort,
//                  blockers raised/resolved, comments, today picks; time-in-phase strip
//   My Day         sign in as rlj-dev1 (Priya Raman): work on RLJ and RTL, non-project time,
//                  today's update posted, standup countdown
//   Team Board     RLJ: 4 of 5 updates (Farah pending, Rahul on leave), blockers incl. one raised
//                  last Friday; Kavya S (rlj-bench) under "Not on a project"; two pending
//                  invitations (one on RLJ, one with no project yet)
//   Standup        yesterday's finished RLJ session with summary; start a new one as rlj-lead
//   Masking        Rahul is also a member of SEC, which the RLJ PM sees only as client code C-099

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const DOMAIN = "standuphub.test";
const TZ = "Asia/Kolkata";
const PROJECT = { key: "RLJ", name: "RL x Jira Integration", clientCode: "C-031", staleDays: 3, defaultEstimateH: 4 };
const INVITES = [
  { email: `rlj-invite1@${DOMAIN}`, name: "Vikas R", onProject: false },
  { email: `rlj-invite2@${DOMAIN}`, name: "Lina D", onProject: true },
];

type Person = { local: string; name: string };
const PEOPLE = {
  pm: { local: "rlj-pm", name: "Nisha Iyer" },
  lead: { local: "rlj-lead", name: "Sanjay M" },
  lead2: { local: "rlj-lead2", name: "Asha T" },
  dev1: { local: "rlj-dev1", name: "Priya Raman" },
  dev2: { local: "rlj-dev2", name: "Karthik N" },
  qa: { local: "rlj-qa", name: "Meena R" },
  dev3: { local: "rlj-dev3", name: "Rahul V" },
  dev4: { local: "rlj-dev4", name: "Farah K" },
  dev5: { local: "rlj-dev5", name: "Arjun P" },
  // Signed up but not on any project yet: listed under "Not on a project" on the Team Board.
  bench: { local: "rlj-bench", name: "Kavya S" },
} satisfies Record<string, Person>;
type Who = keyof typeof PEOPLE;

// ---------------------------------------------------------------------------
// Dates: working days (Mon–Fri) relative to today in Asia/Kolkata
// ---------------------------------------------------------------------------
function todayIst(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date())
    .reduce<Record<string, string>>((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  return `${parts.year}-${parts.month}-${parts.day}`;
}
function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
function weekday(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
const isWorkday = (iso: string) => weekday(iso) !== 0 && weekday(iso) !== 6;
/** n working days before (n > 0) or after (n < 0) the base date; 0 = base itself. */
function workdays(base: string, n: number): string {
  let day = base;
  const step = n > 0 ? -1 : 1;
  for (let left = Math.abs(n); left > 0; ) {
    day = addDays(day, step);
    if (isWorkday(day)) left -= 1;
  }
  return day;
}
/** A timestamp on an IST calendar date. */
function at(iso: string, hhmm: string): string {
  return new Date(`${iso}T${hhmm}:00+05:30`).toISOString();
}

const TODAY = todayIst();
// On a weekend, "today's" data (leave, updates) is placed on the next Monday so it shows on My Day then.
const DAY = isWorkday(TODAY) ? TODAY : workdays(TODAY, -1);
const PREV = workdays(DAY, 1);
const LAST_FRIDAY = (() => {
  let d = addDays(DAY, -1);
  while (weekday(d) !== 5) d = addDays(d, -1);
  return d;
})();

// ---------------------------------------------------------------------------
// Work items (migration 0016): `stage` is the PHASE (1 Backlog … 7 UAT), `status` the progress in it.
// Phase path 1..stage; createdAgo / inStageAgo / closedAgo in working days before DAY.
// ---------------------------------------------------------------------------
type ItemSpec = {
  ref: string;
  title: string;
  type: "story" | "bug" | "task" | "support";
  assignee: Who | null;
  /** Phase 1 Backlog … 7 UAT. */
  stage: number;
  /** To do / In progress / Done inside the phase (done = completed there). */
  status: "todo" | "in_progress" | "done";
  /** Done tasks: working days since completion. */
  closedAgo?: number;
  estimateH: number | null;
  remainingH: number | null;
  /** Working days from DAY: positive = due later, negative = already overdue; null = no due date. */
  due: number | null;
  createdAgo: number;
  inStageAgo: number;
  /** Reassigned from this person by the lead (assignee_changed event). */
  reassignedFrom?: Who;
};

const ITEMS: ItemSpec[] = [
  // 1 Backlog
  { ref: "bl1", title: "Bi-directional comment sync", type: "story", assignee: null, stage: 1, status: "todo", estimateH: 12, remainingH: null, due: null, createdAgo: 9, inStageAgo: 9 },
  { ref: "bl2", title: "Jira Cloud rate-limit dashboard", type: "task", assignee: "dev5", stage: 1, status: "todo", estimateH: null, remainingH: null, due: null, createdAgo: 4, inStageAgo: 4 },
  // 2 Requirements
  { ref: "rq1", title: "Field mapping spec: RL tasks to Jira issues", type: "story", assignee: "dev1", stage: 2, status: "in_progress", estimateH: 6, remainingH: 4, due: 2, createdAgo: 6, inStageAgo: 2 },
  // 3 Design
  { ref: "ds1", title: "Webhook event schema", type: "task", assignee: "dev2", stage: 3, status: "in_progress", estimateH: 8, remainingH: 6, due: 3, createdAgo: 8, inStageAgo: 2 },
  { ref: "ds2", title: "OAuth 2.0 (3LO) consent flow design", type: "story", assignee: "dev5", stage: 3, status: "todo", estimateH: 6, remainingH: 6, due: 1, createdAgo: 5, inStageAgo: 1 },
  // 4 Development (most open hours: the "piling up" tile)
  { ref: "dv1", title: "Jira OAuth token refresh", type: "story", assignee: "dev1", stage: 4, status: "in_progress", estimateH: 16, remainingH: 10, due: -2, createdAgo: 14, inStageAgo: 6 },
  { ref: "dv2", title: "Issue to task create sync", type: "story", assignee: "dev2", stage: 4, status: "in_progress", estimateH: 12, remainingH: 8, due: 2, createdAgo: 10, inStageAgo: 3 },
  { ref: "dv3", title: "Status mapping engine", type: "story", assignee: "dev5", stage: 4, status: "in_progress", estimateH: 20, remainingH: 14, due: 3, createdAgo: 12, inStageAgo: 4, reassignedFrom: "dev2" },
  { ref: "dv4", title: "Retry queue with exponential backoff", type: "task", assignee: "dev3", stage: 4, status: "in_progress", estimateH: 10, remainingH: 6, due: 4, createdAgo: 11, inStageAgo: 3 },
  { ref: "dv5", title: "Attachment sync", type: "story", assignee: "dev4", stage: 4, status: "in_progress", estimateH: 8, remainingH: null, due: 4, createdAgo: 7, inStageAgo: 2 },
  { ref: "dv6", title: "Custom field transformer", type: "task", assignee: "dev5", stage: 4, status: "todo", estimateH: null, remainingH: null, due: 5, createdAgo: 5, inStageAgo: 1 },
  // 5 Code review
  { ref: "cr1", title: "Webhook signature verification", type: "task", assignee: "dev1", stage: 5, status: "in_progress", estimateH: 8, remainingH: 2, due: 1, createdAgo: 12, inStageAgo: 1 },
  { ref: "cr2", title: "Project link wizard UI", type: "story", assignee: "dev2", stage: 5, status: "in_progress", estimateH: 16, remainingH: 9, due: 2, createdAgo: 15, inStageAgo: 5 },
  { ref: "cr3", title: "Pagination for Jira issue search", type: "bug", assignee: "dev4", stage: 5, status: "in_progress", estimateH: 12, remainingH: 8, due: 2, createdAgo: 9, inStageAgo: 2 },
  { ref: "cr4", title: "Audit log for sync runs", type: "task", assignee: "dev5", stage: 5, status: "in_progress", estimateH: 10, remainingH: 7, due: 3, createdAgo: 10, inStageAgo: 2 },
  { ref: "cr5", title: "Sync error classification", type: "task", assignee: "dev3", stage: 5, status: "todo", estimateH: 8, remainingH: 6, due: 1, createdAgo: 9, inStageAgo: 1 },
  // 6 QA / Testing
  { ref: "qa1", title: "Regression pack: issue create", type: "task", assignee: "qa", stage: 6, status: "in_progress", estimateH: 12, remainingH: 8, due: 2, createdAgo: 13, inStageAgo: 4 },
  { ref: "qa2", title: "Sync conflict resolution tests", type: "task", assignee: "qa", stage: 6, status: "in_progress", estimateH: 8, remainingH: 6, due: 3, createdAgo: 11, inStageAgo: 2 },
  { ref: "qa3", title: "Rate-limit handling tests", type: "task", assignee: "qa", stage: 6, status: "in_progress", estimateH: 6, remainingH: 4, due: 1, createdAgo: 8, inStageAgo: 1 },
  // 7 UAT
  { ref: "ua1", title: "Pilot with client Jira sandbox", type: "support", assignee: "dev1", stage: 7, status: "in_progress", estimateH: 10, remainingH: 6, due: 3, createdAgo: 18, inStageAgo: 2 },
  { ref: "ua2", title: "Admin settings page", type: "story", assignee: "dev4", stage: 7, status: "todo", estimateH: 6, remainingH: 2, due: 2, createdAgo: 14, inStageAgo: 1 },
  // Completed (status done) in the phase they finished in: four within 30 days, one older
  { ref: "dn1", title: "Jira site connection", type: "story", assignee: "dev1", stage: 7, status: "done", closedAgo: 3, estimateH: 8, remainingH: 0, due: null, createdAgo: 20, inStageAgo: 5 },
  { ref: "dn2", title: "Rocketlane API client", type: "story", assignee: "dev2", stage: 7, status: "done", closedAgo: 7, estimateH: 12, remainingH: 0, due: null, createdAgo: 22, inStageAgo: 9 },
  { ref: "dn3", title: "Sync scheduler (cron)", type: "task", assignee: "dev5", stage: 4, status: "done", closedAgo: 12, estimateH: 6, remainingH: 0, due: null, createdAgo: 24, inStageAgo: 14 },
  { ref: "dn4", title: "Error notification emails", type: "task", assignee: "dev4", stage: 6, status: "done", closedAgo: 18, estimateH: 4, remainingH: 0, due: null, createdAgo: 26, inStageAgo: 20 },
  { ref: "dn5", title: "Proof of concept: Jira REST v3", type: "task", assignee: "dev2", stage: 4, status: "done", closedAgo: 32, estimateH: 6, remainingH: 0, due: null, createdAgo: 40, inStageAgo: 34 },
];

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Check .env.local.`); // name only, never the value
  return value;
}

function check<T>(label: string, result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(`${label} failed: ${result.error.message}`);
  return result.data;
}

async function ensureUsers(admin: SupabaseClient): Promise<Map<Who, string>> {
  const byEmail = new Map<string, string>();
  for (let page = 1; ; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listUsers failed: ${error.message}`);
    for (const u of data.users) if (u.email) byEmail.set(u.email.toLowerCase(), u.id);
    if (data.users.length < 200) break;
  }
  const ids = new Map<Who, string>();
  for (const [who, person] of Object.entries(PEOPLE) as [Who, Person][]) {
    const email = `${person.local}@${DOMAIN}`;
    let id = byEmail.get(email);
    if (!id) {
      const { data, error } = await admin.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: { full_name: person.name },
      });
      if (error || !data.user) {
        throw new Error(`createUser failed for ${person.local}: ${error?.message ?? "no user"} (run pnpm seed first)`);
      }
      id = data.user.id;
    }
    check(
      `profile ${person.local}`,
      await admin
        .from("profiles")
        .upsert({ id, name: person.name, email, global_role: "user", location: "IN", timezone: TZ }, { onConflict: "id" }),
    );
    ids.set(who, id);
  }
  return ids;
}

async function main(): Promise<void> {
  const admin = createClient(requireEnv("NEXT_PUBLIC_SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  console.log(`RL x Jira Integration seed – today ${TODAY} (${TZ}); data anchored on ${DAY}`);

  const id = await ensureUsers(admin);
  const uid = (who: Who) => id.get(who)!;
  const allIds = [...id.values()];

  // --- Reset: the RLJ project (cascades members, items, events, blockers, standups)
  // and the demo invitations.
  check("delete project", await admin.from("projects").delete().eq("key", PROJECT.key));
  check("delete invitations", await admin.from("invitations").delete().in("email", INVITES.map((i) => i.email)));
  check("delete leave", await admin.from("leave").delete().in("user_id", allIds));
  check("delete non-project time", await admin.from("non_project_time").delete().in("user_id", allIds));
  check("delete daily updates", await admin.from("daily_updates").delete().in("user_id", allIds));

  // --- Project and members
  const project = check(
    "insert project",
    await admin
      .from("projects")
      .insert({
        key: PROJECT.key,
        name: PROJECT.name,
        client_code: PROJECT.clientCode,
        stale_days: PROJECT.staleDays,
        default_estimate_h: PROJECT.defaultEstimateH,
        standup_time: "10:00",
        timebox_min: 15,
        timezone: TZ,
      })
      .select("id")
      .single(),
  ) as { id: string };

  const members: Array<{ who: Who; role: "admin" | "member" }> = [
    { who: "pm", role: "admin" },
    { who: "lead", role: "admin" }, // Sanjay M leads the project (project admin)
    { who: "lead2", role: "member" },
    { who: "dev1", role: "member" },
    { who: "dev2", role: "member" },
    { who: "qa", role: "member" },
    { who: "dev3", role: "member" },
    { who: "dev4", role: "member" },
    { who: "dev5", role: "member" },
  ];
  check(
    "insert members",
    await admin
      .from("project_members")
      .insert(members.map((m) => ({ project_id: project.id, user_id: uid(m.who), project_role: m.role }))),
  );

  // Other projects from `pnpm seed`, for cross-project load and masking (skipped if absent).
  const others = (check("other projects", await admin.from("projects").select("id, key").in("key", ["RTL", "PAY", "SEC"])) ??
    []) as Array<{ id: string; key: string }>;
  const otherId = new Map(others.map((p) => [p.key, p.id]));
  const crossMembers: Array<{ who: Who; key: string }> = [
    { who: "dev1", key: "RTL" },
    { who: "dev2", key: "PAY" },
    { who: "dev3", key: "SEC" },
  ];
  for (const cm of crossMembers) {
    const pid = otherId.get(cm.key);
    if (!pid) continue;
    check(
      `member ${cm.key}`,
      await admin
        .from("project_members")
        .upsert({ project_id: pid, user_id: uid(cm.who), project_role: "member" }, { onConflict: "project_id,user_id" }),
    );
  }

  // --- Pending invitations (written directly with the service role; the RPC needs a signed-in
  // caller). One has no project yet, one is for RLJ.
  for (const invite of INVITES) {
    const row = check(
      "insert invitation",
      await admin
        .from("invitations")
        .insert({ email: invite.email, name: invite.name, global_role: "user", invited_by: uid("pm") })
        .select("id")
        .single(),
    ) as { id: string };
    if (invite.onProject) {
      check(
        "insert invitation project",
        await admin
          .from("invitation_projects")
          .insert({ invitation_id: row.id, project_id: project.id, project_role: "member" }),
      );
    }
  }

  // --- Leave, non-project time, holiday
  check(
    "insert leave",
    await admin.from("leave").insert([
      { user_id: uid("dev3"), date: DAY, portion: 1 }, // Rahul on leave today: skipped in standup
      { user_id: uid("dev4"), date: workdays(DAY, -2), portion: 0.5 }, // Farah half day later this week
      { user_id: uid("qa"), date: workdays(DAY, -6), portion: 1 },
    ]),
  );
  check(
    "insert non-project time",
    await admin.from("non_project_time").insert([
      { user_id: uid("dev2"), weekday: 1, category: "interview", hours: 2, title: "Interview panel" }, // every Monday
      { user_id: uid("dev1"), date: DAY, category: "training", hours: 1, title: "Security awareness training" },
    ]),
  );
  check(
    "upsert holiday",
    await admin.from("holidays").upsert({ location: "IN", date: "2026-12-25", name: "Christmas" }, { onConflict: "location,date" }),
  );

  // --- Work items (final state; history is written below)
  const stageEntries = (spec: ItemSpec): Array<{ stage: number; date: string }> => {
    const out: Array<{ stage: number; date: string }> = [];
    const span = Math.max(0, spec.createdAgo - spec.inStageAgo);
    for (let s = 1; s <= spec.stage; s += 1) {
      const ago =
        s === 1
          ? spec.createdAgo
          : s === spec.stage
            ? spec.inStageAgo
            : spec.createdAgo - Math.round((span * (s - 1)) / Math.max(1, spec.stage - 1));
      out.push({ stage: s, date: workdays(DAY, ago) });
    }
    return out;
  };
  const timeOf = (i: number, offset = 0) => {
    const minutes = 9 * 60 + 30 + ((i * 47 + offset * 23) % 420);
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  };

  const closedAt = (spec: ItemSpec, i: number) => at(workdays(DAY, spec.closedAgo ?? 0), timeOf(i, 3));
  const itemRows = ITEMS.map((spec, i) => {
    const entries = stageEntries(spec);
    const current = entries[entries.length - 1];
    return {
      project_id: project.id,
      title: spec.title,
      type: spec.type,
      assignee_id: spec.assignee ? uid(spec.assignee) : null,
      stage: spec.stage,
      status: spec.status,
      estimate_h: spec.estimateH,
      remaining_h: spec.status === "done" ? 0 : spec.remainingH,
      due_date: spec.due === null ? null : workdays(DAY, -spec.due),
      external_ref: `RLJ-SEED-${spec.ref}`,
      created_at: at(entries[0].date, timeOf(i)),
      stage_since: at(current.date, timeOf(i, 1)),
      status_since:
        spec.status === "done" ? closedAt(spec, i) : at(current.date, spec.status === "in_progress" ? "11:15" : timeOf(i, 1)),
      closed_at: spec.status === "done" ? closedAt(spec, i) : null,
    };
  });
  const inserted = check(
    "insert items",
    await admin.from("work_items").insert(itemRows).select("id, key, external_ref"),
  ) as Array<{ id: string; key: string; external_ref: string }>;
  const itemId = new Map(inserted.map((r) => [r.external_ref.replace("RLJ-SEED-", ""), r.id]));
  const itemKey = new Map(inserted.map((r) => [r.external_ref.replace("RLJ-SEED-", ""), r.key]));
  const iid = (ref: string) => itemId.get(ref)!;

  // --- Blockers: one open since last Friday, one raised today, one resolved (blocked days in strip)
  const blockers = [
    {
      ref: "dv4", who: "dev3" as Who, owner: "lead" as Who, category: "dependency",
      description: "Waiting for the client's Jira admin to raise the API rate limit",
      raised: at(LAST_FRIDAY, "15:20"), resolved: null as string | null, note: null as string | null,
    },
    {
      ref: "qa3", who: "qa" as Who, owner: "pm" as Who, category: "environment",
      description: "Staging Jira project is missing the workflow scheme",
      raised: at(DAY, "09:05"), resolved: null, note: null,
    },
    {
      ref: "dv1", who: "dev1" as Who, owner: "lead" as Who, category: "access",
      description: "No OAuth app credentials for the client Jira site",
      raised: at(workdays(DAY, 5), "11:00"), resolved: at(workdays(DAY, 4), "16:30"),
      note: "Client shared the OAuth app credentials",
    },
  ];
  const blockerIds: string[] = [];
  for (const b of blockers) {
    const row = check(
      "insert blocker",
      await admin
        .from("blockers")
        .insert({
          work_item_id: iid(b.ref),
          raised_by: uid(b.who),
          owner_id: uid(b.owner),
          category: b.category,
          description: b.description,
          raised_at: b.raised,
        })
        .select("id")
        .single(),
    ) as { id: string };
    blockerIds.push(row.id);
    if (b.resolved) {
      check(
        "resolve blocker",
        await admin.from("blockers").update({ resolved_at: b.resolved, note: b.note }).eq("id", row.id),
      );
    }
  }

  // --- Daily updates: yesterday for all, today for 4 of 5 in Sanjay's group (Farah pending, Rahul on leave)
  const updates = [
    { who: "dev1" as Who, date: PREV, status: "on_track", yesterday: "Moved the token refresh to Development; started the field mapping spec.", today: ["dv1", "rq1"], blockers: "" },
    { who: "dev2" as Who, date: PREV, status: "on_track", yesterday: "Link wizard review comments addressed.", today: ["cr2"], blockers: "" },
    { who: "qa" as Who, date: PREV, status: "on_track", yesterday: "Regression pack: 40 of 60 cases run.", today: ["qa1"], blockers: "" },
    { who: "dev4" as Who, date: PREV, status: "on_track", yesterday: "Pagination fix raised for review.", today: ["cr3"], blockers: "" },
    { who: "dev5" as Who, date: PREV, status: "at_risk", yesterday: "Status mapping: 3 of 7 workflows mapped.", today: ["dv3"], blockers: "" },
    { who: "dev1" as Who, date: DAY, status: "on_track", yesterday: "Token refresh: retry on 401 done, tests pending. Mapping spec reviewed with Nisha.", today: ["cr1", "dv1"], blockers: "" },
    { who: "dev2" as Who, date: DAY, status: "at_risk", yesterday: "Create sync handles subtasks now.", today: ["dv2", "cr2"], blockers: "Link wizard stuck in review for 5 days." },
    { who: "qa" as Who, date: DAY, status: "blocked", yesterday: "Conflict tests 50% done.", today: ["qa3", "qa1"], blockers: "Staging Jira workflow scheme missing." },
    { who: "dev5" as Who, date: DAY, status: "at_risk", yesterday: "Audit log PR raised.", today: ["dv3", "cr4"], blockers: "Load is over capacity this week." },
  ];
  check(
    "insert daily updates",
    await admin.from("daily_updates").insert(
      updates.map((u) => ({
        user_id: uid(u.who),
        date: u.date,
        status: u.status,
        yesterday: u.yesterday,
        today_item_ids: u.today.map(iid),
        blockers_text: u.blockers,
      })),
    ),
  );

  // --- History: replace the trigger-written rows (stamped "now") with a dated, realistic timeline.
  // Seed-only: app code never writes item_events except comments (AGENTS.md); the triggers still
  // ran for every insert above, so the schema rules were exercised.
  check("clear seeded history", await admin.from("item_events").delete().in("work_item_id", [...itemId.values()]));

  type Ev = {
    work_item_id: string;
    event_type: string;
    actor_id: string | null;
    at: string;
    before?: Record<string, unknown> | null;
    after?: Record<string, unknown> | null;
    comment?: string | null;
  };
  const events: Ev[] = [];
  ITEMS.forEach((spec, i) => {
    const entries = stageEntries(spec);
    const item = iid(spec.ref);
    const assignee = spec.assignee ? uid(spec.assignee) : null;
    const firstAssignee = spec.reassignedFrom ? uid(spec.reassignedFrom) : assignee;
    events.push({
      work_item_id: item,
      event_type: "created",
      actor_id: uid("pm"),
      at: at(entries[0].date, timeOf(i)),
      after: {
        key: itemKey.get(spec.ref),
        title: spec.title,
        type: spec.type,
        stage: 1,
        assignee_id: firstAssignee,
        estimate_h: spec.estimateH,
        due_date: spec.due === null ? null : workdays(DAY, -spec.due),
      },
    });
    for (let k = 1; k < entries.length; k += 1) {
      const from = entries[k - 1].stage;
      const to = entries[k].stage;
      const actor = to === 2 ? uid("lead") : (assignee ?? uid("lead"));
      events.push({
        work_item_id: item,
        event_type: "stage_changed",
        actor_id: actor,
        at: at(entries[k].date, k === entries.length - 1 ? timeOf(i, 1) : timeOf(i, k + 2)),
        before: { stage: from },
        after: { stage: to },
      });
    }
    if (spec.reassignedFrom && entries.length > 2) {
      events.push({
        work_item_id: item,
        event_type: "assignee_changed",
        actor_id: uid("lead"),
        at: at(entries[1].date, "17:10"),
        before: { assignee_id: uid(spec.reassignedFrom) },
        after: { assignee_id: assignee },
      });
    }
    // Work started: To do → In progress when the task reached its first real phase.
    if (spec.status !== "todo" && entries.length > 1) {
      const first = entries[1];
      events.push({
        work_item_id: item,
        event_type: "status_changed",
        actor_id: assignee ?? uid("lead"),
        at: at(first.date, "11:15"),
        before: { status: "todo", stage: first.stage },
        after: { status: "in_progress", stage: first.stage },
      });
    }
    // Completed in its phase.
    if (spec.status === "done") {
      events.push({
        work_item_id: item,
        event_type: "closed",
        actor_id: assignee ?? uid("lead"),
        at: closedAt(spec, i),
        before: { status: "in_progress", stage: spec.stage },
        after: { status: "done", stage: spec.stage },
      });
    }
    if (spec.status !== "done" && spec.stage >= 4 && spec.stage <= 7 && spec.remainingH !== null) {
      events.push({
        work_item_id: item,
        event_type: "remaining_changed",
        actor_id: assignee,
        at: at(workdays(DAY, Math.max(0, Math.min(1, spec.inStageAgo))), "18:05"),
        before: { remaining_h: spec.remainingH + 2 },
        after: { remaining_h: spec.remainingH },
      });
    }
  });
  blockers.forEach((b, k) => {
    events.push({
      work_item_id: iid(b.ref),
      event_type: "blocker_raised",
      actor_id: uid(b.who),
      at: b.raised,
      after: { blocker_id: blockerIds[k], category: b.category, description: b.description, owner_id: uid(b.owner) },
    });
    if (b.resolved) {
      events.push({
        work_item_id: iid(b.ref),
        event_type: "blocker_resolved",
        actor_id: uid(b.owner),
        at: b.resolved,
        before: { blocker_id: blockerIds[k], description: b.description },
        after: { note: b.note },
      });
    }
  });
  updates
    .filter((u) => u.date === DAY)
    .forEach((u, k) =>
      u.today.forEach((ref, j) =>
        events.push({
          work_item_id: iid(ref),
          event_type: "picked_today",
          actor_id: uid(u.who),
          at: at(DAY, `09:${String(10 + k * 3 + j).padStart(2, "0")}`),
          after: { date: DAY },
        }),
      ),
    );
  const comments: Array<{ ref: string; who: Who; ago: number; text: string }> = [
    { ref: "cr2", who: "lead", ago: 2, text: "Please split the wizard into two PRs so review can move." },
    { ref: "dv1", who: "pm", ago: 4, text: "Client confirmed tokens expire after 1 hour." },
    { ref: "qa1", who: "qa", ago: 1, text: "Two failures traced to the field mapping spec; logged." },
  ];
  for (const c of comments) {
    events.push({ work_item_id: iid(c.ref), event_type: "comment", actor_id: uid(c.who), at: at(workdays(DAY, c.ago), "12:40"), comment: c.text });
  }
  check("insert history", await admin.from("item_events").insert(events));

  // --- Yesterday's finished standup (Sanjay's group) with a saved summary
  const attendance = {
    [uid("dev1")]: "present",
    [uid("dev2")]: "late",
    [uid("qa")]: "present",
    [uid("dev3")]: "present",
    [uid("dev4")]: "absent",
  };
  const perPersonSecs = { [uid("dev1")]: 150, [uid("dev2")]: 210, [uid("qa")]: 170, [uid("dev3")]: 95, [uid("dev4")]: 0 };
  const summary = [
    `Standup – ${PROJECT.key} · ${PROJECT.name} – ${PREV} (lead: Sanjay M)`,
    "Duration 12:05 of 15:00",
    "Attendance: 4/5 (late: Karthik N; absent: Farah K)",
    "",
    "Priya Raman – On track",
    `  Today: ${itemKey.get("dv1")} Jira OAuth token refresh; ${itemKey.get("rq1")} Field mapping spec`,
    "Karthik N – On track (late)",
    "Meena R – On track",
    "Rahul V – On track",
    "Farah K – Absent",
    "",
    "Open blockers: 1",
    "Over time: Karthik N 3:30",
    "Parking lot:",
    "  - Agree the Jira field mapping sign-off owner with the client",
  ].join("\n");
  check(
    "insert past standup",
    await admin.from("standup_sessions").insert({
      project_id: project.id,
      date: PREV,
      started_at: at(PREV, "10:00"),
      ended_at: at(PREV, "10:12"),
      attendance,
      per_person_secs: perPersonSecs,
      parking_lot: ["Agree the Jira field mapping sign-off owner with the client"],
      summary,
      created_by: uid("lead"),
    }),
  );

  // --- Owners (SEED_OWNER_EMAILS): PM of RLJ, so you can try everything
  const owners = (process.env.SEED_OWNER_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  for (const email of owners) {
    const { data: owner } = await admin.from("profiles").select("id").eq("email", email).maybeSingle();
    if (!owner) {
      console.log(`  owner: ${email} has not signed in yet – sign in once, then rerun`);
      continue;
    }
    check("owner member", await admin.from("project_members").upsert({ project_id: project.id, user_id: owner.id, project_role: "admin" }, { onConflict: "project_id,user_id" }));
    console.log(`  owner: ${email} → PM of ${PROJECT.key}`);
  }

  console.log("");
  console.log(`Done: ${PROJECT.key} with ${ITEMS.length} items, ${events.length} history events, 3 blockers, ${updates.length} daily updates, 1 past standup, ${INVITES.length} pending invitations.`);
  console.log(`Sign in (dev magic link) as ${PEOPLE.pm.local}@${DOMAIN} (PM), ${PEOPLE.lead.local}@${DOMAIN} (lead),`);
  console.log(`${PEOPLE.dev1.local}@${DOMAIN} (developer). Mail arrives in Mailpit: http://127.0.0.1:54324`);
}

main().catch((error: unknown) => {
  console.error(`RLJ seed failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
