# StandupHub – Feature Guide

> Status: describes the app as built on 4 Dec 2026 (Phase 1 blocks 1–7 plus later changes,
> migrations up to 0038). Requirement IDs refer to `PHASE1_PLAN.md` (spec v0.4).
> Audience: delivery leads, developers, QA, PMs, and anyone onboarding to StandupHub.

## 1. What StandupHub is

StandupHub is Mako IT Lab's internal tool for daily standups and planning team capacity. It answers three
questions every day:

1. **What is everyone working on today?** People post a short daily update that links to their tasks.
2. **Who is blocked, and for how long?** Blockers are linked to tasks and get older, and more visible, every day.
3. **Who has room for more work?** Planned load is calculated from task estimates against a fixed
   45-hour week, minus leave, holidays and non-project time.

People are organised **by project**. Each project has **Leads** (database role `admin`) and
**Members**. **System admins** manage people, projects, holidays and invitations.

## 2. Roles and rights

| Role | Where set | Can do |
|---|---|---|
| System admin | `/admin` (global role) | Everything: invite or re-send invites, archive projects and people, keep the holiday list, delete standup sessions, read the audit log |
| Lead (project `admin`) | Project → Members | Manage that project's tasks (assign, change estimates, delete tasks), add existing accounts as members, run the project standup, resolve blockers |
| Member | Project → Members | Edit their own tasks (status, phase, estimate, description), post daily updates, raise blockers, log their own leave |
| Assignee of a task | Task assignee | Edit the task, resolve blockers on it (FR-BLK-01) |

All rights are enforced in **Postgres (RLS + triggers)**. The UI only hides controls for convenience.
Other projects' data is masked for non-members (numbers and client code only, NFR-08).

## 3. Screens

### 3.1 My Day – `/my-day` (FR-UPD-01/03, FR-BKT-01..04, FR-AVL-01/02, FR-BLK-01)
- **Daily update form:** Yesterday, Today note, Today picks (chosen from my open tasks), Blockers.
  These fields accept **@KEY task mentions**. Open tasks I mention under Today are added to my Today picks.
- **My bucket:** my open tasks grouped by **Phase** (1 Backlog … 7 UAT), with one-click
  **Start / Done / Reopen**, phase moves and estimate edits.
- **Availability:** a bar for **today** (based on Today picks, or tasks due or overdue until I post my update) and one for
  **this week**. Each band colour has a text label (Free / Optimal / Over).
- **Leave:** I log my own leave (working days only, not in the past, at most 1 year ahead).
- **My open blockers** with their age.

### 3.2 Team Board – `/board` (FR-UPD-04, FR-AVL-03, FR-BLK-02, FR-STD-07)
- Everyone, grouped by project, including **"Not on a project"**.
- Who has posted today's update. People sorted by **free hours this week**. Planned and done load.
- Open blockers with their age (red after 1 working day), plus stale and overdue tasks.
- Week navigator. An **item picker drawer** for assigning work.
- **Start standup** for a project, or for everyone (system admins).

### 3.3 Standup Mode – `/standup/[id]` (FR-STD-01..05, 07)
- One person's card at a time (Prev / Next). Total and per-person timers ("Over time" label).
- Attendance, add a blocker, parking-lot notes. **End** shows a summary you can copy.
- @mentions are shown as links, with a list of the mentioned tasks.
- Only one standup runs per project, plus one for everyone. A standup closes itself 2 h after it starts
  or at the end of its business day.

### 3.4 Blockers – `/blockers` (FR-BLK-01/02)
- All open blockers you are allowed to see, filtered and summarised by **assignee** (the
  person responsible), with their age in working days and links to the task.
- Resolve: the person who raised it, the assignee, the project Lead or a system admin.

### 3.5 Projects – `/projects`, `/projects/[id]` (FR-ITEM-01, FR-SDLC-05, FR-TEAM-02)
- Active / Archived tabs. The project header shows the generated client code (`INT-0001`…), the description
  and the optional **RL Project ID**.
- **Work items:** a table plus a **Phase board** (drag and drop, ‹ › buttons, "+" per phase,
  Open / All switch, Reopen on completed cards).
- **Members** tab (Lead / Member). Removing a member unassigns their open tasks, after an "Are you sure?" prompt.
- **Settings:** name, description, RL Project ID, default estimate.

### 3.6 Task panel – `?item=<id>` on any page (FR-ITEM-02, FR-HIST-01/02/04)
- Fields: title, type, phase, status, assignee, **Estimate (h)** (0.25–999), due date (up to 2 years
  before or after today), external ref, description (≤ 5000).
- **History timeline**, newest first (who, when, before → after). It is written by DB triggers only.
- Blockers on the task. **Danger zone**: permanent delete (Lead or system admin; you type the task key to confirm).

### 3.7 Timesheet – `/timesheet` (FR-AVL-01/03)
Read-only Mon–Sun grid per person: completed tasks on their **work date**, non-project time (including
weekly repeats) and leave.

### 3.8 People and Admin – `/people/[id]`, `/admin`
- A teammate's bucket (read-only unless you may edit).
- Admin: users and global roles, invitations (Copy link / Email draft; links valid 14 days; can be
  re-sent), archive and unarchive, the India holiday list, non-project time, audit log, design reference
  (`/admin/design`).

## 4. Business rules (summary)

| Rule | Value |
|---|---|
| Standard week | 45 h (9 h/day, the same for everyone; use leave or non-project time to reduce it) |
| Working days | Mon–Fri minus company holidays (location `IN`) |
| Business date | Asia/Kolkata (`COMPANY_TIME_ZONE`). Clock times are shown in the viewer's time zone |
| Planned load | Hours of open tasks in phases 2–7, plus done tasks on their work date, ÷ capacity |
| Planned limit | `planned_allocation_cap`, default **80%** (20% kept for ad hoc work). Enforced by Server Actions and a DB trigger |
| Open task | status ≠ done. Done keeps its phase and sets `closed_at` |
| Archive | Reversible, system admins only. Archived projects are read-only and archived people leave active projects |

## 5. Security and compliance
- Google SSO limited to the company domain. Invitations are created by system admins only.
- RLS on every table. SECURITY DEFINER functions live in the `private` schema. The service-role key is never used in
  request code.
- Every change to setup data is audited (`audit_log`). Task history comes from triggers.
- Hosting: Vercel + Supabase Cloud (decision D1, needs IT Security sign-off before production).

## 6. Not yet done
- Staging and production deployment (`docs/DEPLOY.md`).
- Should items in `PHASE1_PLAN.md` §10 (CSV import, cycle time, timeline comments, …).
- **Rocketlane integration**: see `docs/RL_APP_PLAN.md`.
