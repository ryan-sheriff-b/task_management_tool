# StandupHub for Rocketlane – Custom App Plan

> Status: **DRAFT plan, for review by PM / Delivery Head and IT Security.** No code yet.
> Date: 4 Dec 2026. This is spec Phase 2, "Rocketlane sync" (`PHASE1_PLAN.md` §9, §10.8).
> New requirement IDs use the prefix **FR-RL-xx**.
>
> ⚠️ **Verify every Rocketlane (RL) detail.** This plan was written without access to
> developer.rocketlane.com. Every SDK call, manifest key, endpoint, webhook and placeholder behaviour
> marked **(verify)** must be checked against
> <https://developer.rocketlane.com/v1.3/docs/front-end-apps-copy-1> and the
> [API Explorer](https://developer.rocketlane.com/docs/api-explorer) before build starts (step R0).

## 1. Goal

Bring the StandupHub standup workflow **into Rocketlane** as a custom app, so delivery teams do not
switch tools:

| # | Screen inside RL | Based on StandupHub | Req ID |
|---|---|---|---|
| 1 | **My Day** | `/my-day` | FR-RL-01 |
| 2 | **Team Board** | `/board` | FR-RL-02 |
| 3 | **Blockers** | `/blockers` | FR-RL-03 |
| 4 | **Tasks (simplified)**: Line items → tasks, "Easy Projects" style | Project → Work items | FR-RL-04 |
| 5 | **Lead / Dev roles** from RL project **placeholders** | Project → Members (Lead / Member) | FR-RL-05 |
| – | Data sync with the RL REST API | – | FR-RL-06 |
| – | Sign-in and identity mapping | – | FR-RL-07 |

Out of scope for this phase: Standup Mode inside RL (a link opens StandupHub), Timesheet, Admin,
invitations, RL time-entry push (Should, §9), and billing or financial fields.

## 2. Key decisions (to confirm)

| # | Question | Recommendation | Alternative |
|---|---|---|---|
| RL-D1 | System of record | **StandupHub (Supabase) stays the system of record** for updates, blockers, load and history. RL projects, line items, tasks and placeholders are **synced in**, and task status, phase and assignee changes are **written back** to RL. All of today's RLS, triggers, the planned limit and audit keep working. | RL is the only source: the app reads and writes RL tasks directly and stores only updates and blockers. This is simpler to sync, but we lose the DB-enforced limit, history triggers and masking. |
| RL-D2 | How the screens render | **Native RL widgets** (a small React bundle built with the RL app CLI **(verify)**) that call a **StandupHub API** (`/api/rl/*`). They look like RL and keep our rules on the server. | iframe-embed the existing Next.js pages. This is fastest, but third-party cookies (Safari, Chrome) break Supabase sessions in iframes. Use it only for a proof of concept. |
| RL-D3 | Identity | Match the RL user **by email** (company domain only) to `profiles.email`. There is no automatic account creation; invitations stay with system admins. | Allow access to any RL user. Rejected: this would bypass the invitation rule (migration 0027). |
| RL-D4 | Where Lead / Dev comes from | **RL placeholders** on the project: placeholder "Lead" → `project_role = admin`, "Dev" (and other mapped names) → `member`. The mapping table is kept by system admins. | Set roles only in StandupHub. |
| RL-D5 | Line items | **Line item = RL phase** (verify that RL phases suit this). Tasks under it = RL tasks. StandupHub's own 1–7 **Phase** stays the SDLC phase. | Line item = RL parent task, with subtasks as tasks. |
| RL-D6 | Sync trigger | **RL webhooks (verify availability)** for near real-time sync, plus a **Vercel Cron reconcile** every 15 min as a safety net | Polling only |

## 3. Architecture

```
┌──────────── Rocketlane (browser) ─────────────┐
│  Custom app widgets (left nav / project tab)   │
│  My Day · Team Board · Blockers · Tasks · Roles│
│    │ rliSdk: current user + project (verify)   │
└────┼───────────────────────────────────────────┘
     │ HTTPS, Bearer = StandupHub session (FR-RL-07)
┌────▼──────── StandupHub (Next.js on Vercel) ───┐      ┌──────────── Rocketlane REST API ─┐
│ /api/rl/*  route handlers → zod → Supabase     │      │ api-key header (verify)          │
│   with the USER's session (RLS applies)        │      │ projects · phases · tasks ·      │
│ /api/rl/webhook  (signature check)  ───────────┼─────►│ users · placeholders · fields    │
│ cron /api/rl/reconcile                         │◄─────┤ webhooks (verify)                │
│ lib/rl/client.ts (server-only, key from env)   │      └──────────────────────────────────┘
└────┬───────────────────────────────────────────┘
     │
┌────▼──── Supabase Postgres (RLS + triggers) ───┐
│ existing tables + rl_* mapping tables (§6)     │
└────────────────────────────────────────────────┘
```

Principles (from AGENTS.md):
- **User-initiated reads and writes use the user's Supabase session**, so RLS decides. The widget never
  receives the RL API key.
- **The RL sync worker** (webhook + cron) is not request code acting for a user. It runs as a dedicated
  `rl_sync` database role, or as SECURITY DEFINER functions in `private` limited to the `rl_*` tables and
  synced columns. It does **not** use the service-role client. Needs IT Security review (open question Q3).
- The RL API key lives in **Vercel encrypted env vars** (`RL_API_KEY`, `RL_WEBHOOK_SECRET`) and is never
  `NEXT_PUBLIC_` or logged. In the RL app it goes in a **secure installation parameter (verify)** only if a
  serverless RL-side function needs it.

## 4. Sign-in inside Rocketlane (FR-RL-07)

1. The widget loads and reads the current RL user (email) and project ID through the RL front-end SDK **(verify:
   `rliSdk` init and `data.get("user")`, `data.get("project")` or the equivalent)**.
2. If there is no StandupHub session in widget storage, show **"Connect StandupHub"**. This opens a **popup** to
   `https://<standuphub>/rl/connect`, where the normal Google SSO runs (company domain).
3. The popup returns a short-lived Supabase access token and refresh token to the widget through `postMessage`
   (origin-checked against the RL tenant domain).
4. On every call, the API checks that the **RL email = the Supabase user email**. If they differ, it returns 403.
5. Logout and expiry: refresh the token when needed. Revoke on the StandupHub logout.

Archived people and people with no StandupHub account get an "Ask a system admin to invite you" message.

## 5. Screens

### 5.1 My Day – left-nav widget (FR-RL-01)
Same content as `/my-day`: daily update (Yesterday / Today / Blockers with @KEY mentions, Today picks),
my bucket by Phase with **Start / Done / Reopen**, today and week availability bars with text labels,
self-service leave, and my open blockers.
- Task keys show the **RL task link** next to the StandupHub key when synced.
- Status changes call `setItemStatus` logic (shared with the web app). A sync job then writes the RL status
  **(verify the RL status field and values)**.

### 5.2 Team Board – left-nav widget plus project-tab widget (FR-RL-02)
- Left nav: everyone, by project (same as `/board`).
- Project tab: the board filtered to **this RL project** (resolved through `projects.rocketlane_project_id`).
- Submission tracker, free hours this week, open blockers with age, stale and overdue tasks.
  **Start standup** opens StandupHub Standup Mode in a new tab.

### 5.3 Blockers – left-nav plus project-tab widget (FR-RL-03)
- Same as `/blockers`: filter and summary by assignee, age in working days, Resolve for the raiser, assignee,
  Lead or sysadmin (`canResolveBlocker`, enforced by `can_manage_blocker`).
- Optional (Should): post a comment on the RL task when a blocker is raised or resolved **(verify the comments API)**.

### 5.4 Tasks, simplified – project-tab widget (FR-RL-04)
"Easy Projects" layout: a simple list of **Line items**, each expandable to its tasks.

```
▸ Line item: Login module            (RL phase)     3 open · 14 h
    INT-0004-12  API: OTP endpoint    Dev: Priya   Phase 4 Dev   In progress  6 h   due 9 Dec
    INT-0004-13  UI: login screen     Dev: Arun    Phase 2 Design To do       4 h
    [+ Add task]
▸ Line item: Reports                                 0 open
[+ Add line item]
```
- **Add line item** (Lead): title, optional description. Creates the RL phase **(verify)** and a local `line_items` row.
- **Add task** under a line item (Lead or project member): title, assignee (project Devs and Leads), Estimate (h),
  due date, Phase. Creates the StandupHub task and the RL task in that phase **(verify the create-task fields)**.
  The planned-limit rule applies (friendly message, plus the DB trigger).
- Inline: status (Start / Done / Reopen), Phase, assignee, estimate. Clicking a row opens a light task panel
  with history.
- There are no other fields. RL-only fields stay in RL.

### 5.5 Lead / Dev roles from RL placeholders – project-tab widget (FR-RL-05)
RL project templates define **placeholders** (role slots, for example "Tech Lead", "Developer") that are assigned to
real users on a project **(verify the placeholder API: list project placeholders, assign or unassign a user)**.

- **Mapping (system admin, once):** table `rl_placeholder_roles`: RL placeholder name or ID → StandupHub
  role `lead` (`admin`) or `dev` (`member`). Unmapped placeholders are ignored.
- **Roles widget (Lead or sysadmin):** shows this project's placeholders, who fills each one, and the StandupHub
  role it gives. Actions:
  - **Assign a person to a placeholder.** This calls the RL assign-placeholder API, then upserts `project_members` with
    the mapped role.
  - **Unassign.** This calls the RL API, then removes or downgrades the membership (0022 unassigns their open tasks after an
    "Are you sure? N open tasks" prompt, as today).
- **Inbound sync:** placeholder assignments changed in RL are applied to `project_members` by the sync worker.
  Rules: an RL user must match an active, non-archived profile; **"Lead" changes made in RL need a system admin
  or a project Lead to have made them** (verify that the webhook payload has the actor; otherwise, put them in a queue for sysadmin approval).
  Every change is written to `audit_log` with `source = 'rocketlane'`.
- Conflicts: RL wins for placeholder-mapped members. Members added only in StandupHub are kept and marked
  "not in RL".

## 6. Data model changes (new migrations, forward-only)

| Migration | Change |
|---|---|
| 0039 `rl_links` | `rl_object_links(object_type text check in ('project','phase','task','user'), local_id uuid, rl_id text, last_synced_at timestamptz, rl_updated_at timestamptz, unique(object_type, rl_id), unique(object_type, local_id))` |
| 0040 `line_items` | `line_items(id, project_id → projects, title ≤ 200, description ≤ 2000, sort_order, archived_at, created_by, created_at)`, plus `work_items.line_item_id` (nullable, same project, enforced by a trigger). History event `line_item_changed`. |
| 0041 `rl_placeholder_roles` | `rl_placeholder_roles(placeholder_key text unique, label, role project_role)` (sysadmin only), plus `project_members.rl_placeholder_key` (nullable) |
| 0042 `rl_sync_log` | `rl_sync_log(id, direction in/out, object_type, rl_id, local_id, status ok/error/skipped, message, created_at)`. Readable by sysadmins only. It contains **no payload bodies** (no PII or secrets). |
| 0043 sync role / functions | `private.rl_apply_*` SECURITY DEFINER functions (`search_path = ''`), with execute granted only to the sync role, plus pgTAP tests |

Each table gets: `enable row level security`, explicit policies, `revoke all … from anon`, an audit
trigger, and pgTAP tests in `supabase/tests/`. Types are added with `pnpm db:types`.

## 7. RL API mapping (verify all)

| Purpose | RL endpoint (expected, API v1.0) | Direction |
|---|---|---|
| Auth | header `api-key: <RL_API_KEY>`, base `https://api.rocketlane.com/api/1.0` | – |
| Projects | `GET /projects`, `GET /projects/{id}` | in (link by `rocketlane_project_id`) |
| Phases (line items) | `GET /phases?projectId=`, `POST /phases` | in / out |
| Tasks | `GET /tasks?projectId=`, `POST /tasks`, `PUT /tasks/{id}`, `DELETE /tasks/{id}` | in / out |
| Task assignees | add or remove assignees on a task | out |
| Users | `GET /users` (match by email) | in |
| Placeholders | list project placeholders, assign or unassign a user | in / out |
| Custom fields | `GET /fields` (to store the StandupHub key or phase on the RL task, if wanted) | out |
| Webhooks | task, phase, project member or placeholder events, with a signature header | in |

Field mapping (first cut): RL task name ↔ title · RL assignee ↔ assignee · RL effort or estimate ↔
`estimate_h` · RL due date ↔ `due_date` · RL status ↔ `status` (To do / In progress / Done; the
value map is set in config) · RL phase ↔ `line_item_id`. StandupHub **Phase 1–7** has no RL equivalent. It goes
in an RL custom field (Should).

Sync rules:
- **Outbound** (a user changes something in StandupHub): an after-commit job pushes it to RL, with retry and backoff. If it fails, the change is shown
  as "Not synced" (with a retry button for Leads). StandupHub stays correct.
- **Inbound** (webhook or cron): compare `rl_updated_at`. **Last write wins per field.** The planned-limit trigger applies
  to inbound changes too. If RL assigns over the limit, the change is applied as **unassigned + flagged** on the
  Team Board instead of being lost (the planned limit is not checked when there is no JWT, migration 0024). This needs a decision (Q4).
- Rate limits: respect RL rate limits and `Retry-After` **(verify the limits)**. Pages are fetched in batches. The cron reconciles
  only projects that have an RL ID.
- Deletes in RL: the task is **archived or flagged**, not hard-deleted (keeps history). Hard delete stays a StandupHub Lead
  action (0031).

## 8. Security and compliance (ISO 27001 / SOC 2 / DPDP)
- The RL API key is kept in Vercel env vars (or a secrets manager) and rotated every 90 days. Each environment (staging, prod) has its own key.
- The webhook endpoint checks the HMAC signature and timestamp (replay window of 5 min) **(verify the RL signing scheme)**. If there is no
  signing, use a long random URL token plus an IP allow-list.
- `postMessage` origin checks. Strict CSP `frame-ancestors` limited to the RL tenant domain if any page is
  iframed.
- No PII in logs or `rl_sync_log`. Errors go through `dbFailure`-style safe messages.
- OWASP: zod on every `/api/rl/*` input. CORS limited to the RL app origin. Rate limiting on `/api/rl/*`.
- A data-flow diagram plus DPIA note for IT Security (personal data: names, emails, leave dates).

## 9. Delivery plan (estimates are ranges, for review by PM / Delivery Head)

| Step | Scope | Estimate |
|---|---|---|
| R0 | Spike: confirm the RL SDK, manifest, widget locations, placeholder and webhook APIs on a sandbox tenant. Update this doc | 1–2 days |
| R1 | Migrations 0039–0043 + pgTAP + `lib/rl/client.ts` (typed, zod-parsed responses) + config | 2–3 days |
| R2 | Sign-in (FR-RL-07) + `/api/rl/*` read endpoints for My Day, Board and Blockers | 2–3 days |
| R3 | RL app widgets: My Day, Team Board, Blockers (FR-RL-01..03) | 3–5 days |
| R4 | Tasks simplified: line items + tasks with two-way sync (FR-RL-04, FR-RL-06) | 4–6 days |
| R5 | Placeholder roles: mapping, widget, inbound sync (FR-RL-05) | 2–4 days |
| R6 | Webhooks + cron reconcile + retry UI + sync log | 2–3 days |
| R7 | QA on staging RL tenant, security review, docs | 2–3 days |
| **Total** | | **about 18–29 working days** (1 full-stack developer; less with 2) |

Assumptions: a sandbox RL tenant with admin rights and an API key is available. The RL front-end SDK supports
left-nav and project-tab widgets. The RL API exposes placeholders and webhooks. If any of these is false, R0 will
re-plan, for example by using iframes or polling only.

Should (later): push completed task hours to RL **time entries** (to match Timesheet), RL task comments for blockers,
Standup Mode inside RL, and a StandupHub Phase custom field on RL tasks.

## 10. Acceptance criteria (draft)
- A Dev opens RL → My Day, posts an update and marks a task Done. The RL task shows Done within 1 min.
- A Lead adds a line item and two tasks in the Tasks widget. They appear in RL under the matching phase, and on the
  StandupHub Phase board.
- A Lead assigns a user to the "Developer" placeholder in RL. Within 1 min (webhook) or 15 min (cron) the user is a
  Member of the StandupHub project. Unassigning removes them and unassigns their open tasks, and this is audited.
- A Dev cannot change roles or delete tasks from the widgets (RLS refuses, even through direct API calls).
- A non-member sees only masked cross-project numbers on the Team Board.
- Assigning a task over the 80% limit is refused with the friendly message, both from the widget and from the DB.
- No RL API key appears in the browser bundle, network responses or logs.

## 11. Open questions
1. **Q1** Line item = RL phase or RL parent task? (RL-D5)
2. **Q2** The exact placeholder names to map to Lead and Dev (for example "Tech Lead", "Developer", "QA"). Should QA be a Dev?
3. **Q3** Is IT Security OK with a dedicated sync DB role (not the service role) for webhook and cron writes?
4. **Q4** Inbound RL assignment over the planned limit: refuse, or apply as unassigned + flag?
5. **Q5** Which RL plan or tenant do we use, and does it include custom apps, webhooks and the placeholder API?
6. **Q6** Should RL be the system of record instead (RL-D1 alternative)?
