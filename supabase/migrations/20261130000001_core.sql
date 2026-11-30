-- StandupHub core schema (Phase 1, Block 1). Source: PHASE1_PLAN.md section 3.
-- RLS policies live in 20261130000003_rls_core.sql; helper functions in 20261130000002_helpers.sql.

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.item_type as enum ('story', 'bug', 'task', 'support');
create type public.global_role as enum ('user', 'system_admin');
create type public.project_role as enum ('admin', 'member');
create type public.daily_status as enum ('on_track', 'at_risk', 'blocked', 'on_leave');
create type public.item_event_type as enum (
  'created', 'stage_changed', 'assignee_changed', 'estimate_changed', 'remaining_changed',
  'due_changed', 'title_changed', 'closed', 'reopened', 'blocker_raised', 'blocker_resolved',
  'picked_today', 'comment', 'synced'
);
create type public.blocker_category as enum (
  'dependency', 'environment', 'access', 'requirement', 'client', 'technical', 'other'
);
create type public.np_category as enum (
  'training', 'pre_sales', 'internal_meeting', 'interview', 'other'
);

-- ---------------------------------------------------------------------------
-- Settings and lookups
-- ---------------------------------------------------------------------------
create table public.app_settings (
  id boolean primary key default true check (id),
  allowed_email_domains text[] not null default '{}'
);

insert into public.app_settings (id, allowed_email_domains) values (true, '{standuphub.test}');

create table public.stages (
  id smallint primary key check (id between 1 and 8),
  name text not null unique,
  counts_in_load boolean not null
);

insert into public.stages (id, name, counts_in_load) values
  (1, 'Backlog', false),
  (2, 'Requirements', true),
  (3, 'Design', true),
  (4, 'Development', true),
  (5, 'Code review', true),
  (6, 'QA / Testing', true),
  (7, 'UAT', true),
  (8, 'Done', false);

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  email text not null unique,
  global_role public.global_role not null default 'user',
  hours_per_day numeric(4,2) not null default 8 check (hours_per_day > 0 and hours_per_day <= 24),
  location text check (location in ('IN', 'UK', 'US', 'AE')),
  timezone text not null default 'Asia/Kolkata',
  created_at timestamptz not null default now()
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  standup_time time not null default '10:00',
  timebox_min int not null default 15 check (timebox_min > 0),
  timezone text not null default 'Asia/Kolkata',
  created_at timestamptz not null default now()
);

create table public.team_leads (
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (team_id, user_id)
);

create table public.team_members (
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  lead_id uuid references public.profiles (id) on delete set null,
  primary key (team_id, user_id)
);

-- ---------------------------------------------------------------------------
-- Projects and allocation
-- ---------------------------------------------------------------------------
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[A-Z][A-Z0-9]{1,9}$'),
  name text not null,
  client_code text not null,
  default_estimate_h numeric(6,2) not null default 4 check (default_estimate_h > 0),
  stale_days int not null default 3 check (stale_days > 0),
  item_seq int not null default 0,
  rocketlane_project_id text,
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  project_role public.project_role not null default 'member',
  primary key (project_id, user_id)
);

create table public.allocations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  percent numeric(5,2) not null check (percent > 0 and percent <= 100),
  from_date date not null,
  to_date date,
  created_at timestamptz not null default now(),
  check (to_date is null or to_date >= from_date)
);

-- ---------------------------------------------------------------------------
-- Leave, non-project time, holidays (NFR-07: leave has no reason column)
-- ---------------------------------------------------------------------------
create table public.leave (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  date date not null,
  portion numeric(2,1) not null check (portion in (0.5, 1)),
  created_at timestamptz not null default now(),
  unique (user_id, date)
);

create table public.non_project_time (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  date date,
  weekday smallint check (weekday between 1 and 5),
  category public.np_category not null,
  hours numeric(4,2) not null check (hours > 0 and hours <= 24),
  created_at timestamptz not null default now(),
  check ((date is null) <> (weekday is null))
);

create table public.holidays (
  location text not null,
  date date not null,
  name text not null,
  primary key (location, date)
);

-- ---------------------------------------------------------------------------
-- Work items and history
-- ---------------------------------------------------------------------------
create table public.work_items (
  id uuid primary key default gen_random_uuid(),
  key text unique,
  project_id uuid not null references public.projects (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 300),
  type public.item_type not null default 'task',
  assignee_id uuid references public.profiles (id) on delete set null,
  stage smallint not null default 1 references public.stages (id),
  stage_since timestamptz not null default now(),
  estimate_h numeric(6,2) check (estimate_h >= 0),
  remaining_h numeric(6,2) check (remaining_h >= 0),
  due_date date,
  external_ref text,
  is_blocked boolean not null default false,
  closed_at timestamptz,
  rocketlane_task_id text,
  last_synced_at timestamptz,
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.item_events (
  id bigint generated always as identity primary key,
  work_item_id uuid not null references public.work_items (id) on delete cascade,
  event_type public.item_event_type not null,
  actor_id uuid references public.profiles (id) on delete set null,
  at timestamptz not null default now(),
  before jsonb,
  after jsonb,
  comment text
);

create table public.daily_updates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  date date not null,
  yesterday text not null default '',
  today_item_ids uuid[] not null default '{}',
  blockers_text text not null default '',
  status public.daily_status not null default 'on_track',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, date)
);

create table public.blockers (
  id uuid primary key default gen_random_uuid(),
  work_item_id uuid not null references public.work_items (id) on delete cascade,
  raised_by uuid references public.profiles (id) default auth.uid(),
  owner_id uuid references public.profiles (id) on delete set null,
  category public.blocker_category not null default 'other',
  description text not null,
  raised_at timestamptz not null default now(),
  resolved_at timestamptz,
  note text
);

-- ---------------------------------------------------------------------------
-- Standups and audit
-- ---------------------------------------------------------------------------
create table public.standup_sessions (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  lead_id uuid references public.profiles (id) on delete set null,  -- null = all leads
  date date not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  attendance jsonb not null default '{}',
  per_person_secs jsonb not null default '{}',
  parking_lot jsonb not null default '[]',
  summary text,
  created_by uuid default auth.uid()
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  at timestamptz not null default now(),
  detail jsonb
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------
create index work_items_open_assignee_idx on public.work_items (assignee_id) where stage < 8;
create index work_items_project_stage_idx on public.work_items (project_id, stage);
create unique index work_items_project_external_ref_key
  on public.work_items (project_id, external_ref) where external_ref is not null;
create index item_events_work_item_at_idx on public.item_events (work_item_id, at desc);
create index daily_updates_date_idx on public.daily_updates (date);
create index blockers_open_work_item_idx on public.blockers (work_item_id) where resolved_at is null;
create index allocations_user_idx on public.allocations (user_id);
create index team_members_user_idx on public.team_members (user_id);
create index project_members_user_idx on public.project_members (user_id);
-- leave(user_id, date) is already provided by the unique (user_id, date) constraint's index.

-- ---------------------------------------------------------------------------
-- Row Level Security: enabled on every table (policies in the rls_core migration)
-- ---------------------------------------------------------------------------
alter table public.app_settings enable row level security;
alter table public.stages enable row level security;
alter table public.profiles enable row level security;
alter table public.teams enable row level security;
alter table public.team_leads enable row level security;
alter table public.team_members enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.allocations enable row level security;
alter table public.leave enable row level security;
alter table public.non_project_time enable row level security;
alter table public.holidays enable row level security;
alter table public.work_items enable row level security;
alter table public.item_events enable row level security;
alter table public.daily_updates enable row level security;
alter table public.blockers enable row level security;
alter table public.standup_sessions enable row level security;
alter table public.audit_log enable row level security;

-- ---------------------------------------------------------------------------
-- Privileges. RLS restricts rows; these grants restrict operations.
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- History and audit rows are append-only and written by triggers / SECURITY DEFINER functions.
revoke update, delete on public.item_events from authenticated;
revoke update, delete on public.audit_log from authenticated;
revoke insert on public.audit_log from authenticated;
