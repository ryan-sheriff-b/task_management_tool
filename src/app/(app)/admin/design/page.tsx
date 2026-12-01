import Link from "next/link";
import { Activity, AlertTriangle, CalendarDays, CircleCheck, Clock, FolderKanban, Users } from "lucide-react";
import { requireSysadmin } from "@/lib/auth/guards";
import { Avatar, AvatarStack } from "@/components/dash/avatar";
import { AvailabilityBar } from "@/components/dash/availability-bar";
import { DataTable, DataTableBody, DataTableCell, DataTableHead, DataTableHeader, DataTableRow } from "@/components/dash/data-table";
import { DefinitionList } from "@/components/dash/definition-list";
import { EmptyState } from "@/components/dash/empty-state";
import { Meter } from "@/components/dash/meter";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";
import { Chip, Dot, Pill, Tag, type Tone } from "@/components/dash/pill";
import { Segmented } from "@/components/dash/segmented";
import { STAGES, STATUS_META, StageBadge, StatusBadge } from "@/components/dash/stage-badge";
import { StatTile } from "@/components/dash/stat-tile";
import { Button, buttonVariants } from "@/components/ui/button";

// Design system reference for system administrators: every primitive with realistic sample props.
// Sample values are fixed here; nothing on this page reads project data.

const TONES: { tone: Tone; name: string }[] = [
  { tone: "good", name: "good" },
  { tone: "warning", name: "warning" },
  { tone: "serious", name: "serious" },
  { tone: "critical", name: "critical" },
  { tone: "info", name: "info" },
  { tone: "muted", name: "muted" },
  { tone: "neutral", name: "neutral" },
];

const SAMPLE_NAMES = ["Arun Kumar", "Priya Nair", "Dev Shah", "Lena Okafor", "Marco Ruiz", "Sam Patel"];

export default async function DesignSystemPage() {
  await requireSysadmin();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Administration"
        title="Design system"
        subtitle="Every StandupHub primitive with sample props. Check both themes: dark is the default, light is in the top bar."
        actions={
          <Link href="/admin" className={buttonVariants({ variant: "outline" })}>
            Back to Administration
          </Link>
        }
      />

      <section aria-label="Stat tiles" className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Open items"
          icon={<FolderKanban />}
          value={24}
          meta="Across 3 projects"
        />
        <StatTile
          label="Hours free this week"
          icon={<Clock />}
          value="30"
          unit="h"
          meta="32 h capacity"
          note={{ tone: "good", text: "Optimal · 94% used" }}
          meter={{ value: 94, tone: "good" }}
        />
        <StatTile
          label="Open blockers"
          icon={<AlertTriangle />}
          value={3}
          meta="On items you can see"
          note={{ tone: "critical", icon: <AlertTriangle />, text: "2 older than 1 working day" }}
        />
        <StatTile
          label="Updates posted"
          icon={<CircleCheck />}
          value={4}
          unit="of 6"
          meter={{ value: 66.7 }}
          meta="2 not posted yet"
        />
      </section>

      <Panel title="Pills" subtitle="24px status pills: soft tinted surface, hairline tone border, a leading dot (or icon) and tone-tinted text mixed toward ink so it stays readable.">
        <div className="flex flex-wrap items-center gap-2.5">
          {TONES.map(({ tone, name }) => (
            <Pill key={tone} tone={tone}>
              {name}
            </Pill>
          ))}
          <Pill tone="critical" icon={<AlertTriangle />}>
            with icon
          </Pill>
          <Pill tone="good" icon={<CircleCheck />}>
            Posted · On track
          </Pill>
          <Pill tone="muted">Not posted</Pill>
        </div>
      </Panel>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Panel title="Tags" subtitle="20px labels with a 6px radius for flags and inline metadata. Same surface as pills; add a dot or icon when it helps scanning.">
          <div className="flex flex-wrap items-center gap-2">
            {TONES.map(({ tone, name }) => (
              <Tag key={tone} tone={tone}>
                {name}
              </Tag>
            ))}
            <Tag tone="critical" icon={<Clock />}>
              Overdue blocker · 2 working days
            </Tag>
            <Tag tone="warning">Stale</Tag>
            <Tag tone="muted">No estimate</Tag>
            <Tag tone="info" dot>
              Current
            </Tag>
          </div>
        </Panel>

        <Panel title="Chips and dots" subtitle="Chips are neutral identifiers (keys, projects) with a crisp card surface; dots carry a soft halo and are always paired with text.">
          <div className="flex flex-wrap items-center gap-2">
            <Chip className="font-mono">PAY</Chip>
            <Chip className="font-mono">RTL</Chip>
            <Chip>Payments revamp</Chip>
            <Chip>Retail portal and a much longer project name that truncates</Chip>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-4 text-[13px] text-ink-2">
            {TONES.map(({ tone, name }) => (
              <span key={tone} className="flex items-center gap-2">
                <Dot tone={tone} />
                {name}
              </span>
            ))}
          </div>
        </Panel>
      </div>

      <Panel title="Meters" subtitle="4px tracks. Markers sit at 80, 100 and 110 on availability bars.">
        <div className="grid gap-5 md:grid-cols-2">
          <div className="flex flex-col gap-2">
            <span className="text-xs text-ink-3">Neutral, 40%</span>
            <Meter value={40} label="Neutral sample" />
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-xs text-ink-3">Info tone, 72%</span>
            <Meter value={72} tone="info" label="Info sample" />
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-xs text-ink-3">Good tone, 94% with markers</span>
            <Meter value={94} tone="good" markers={[80, 100]} max={120} label="Good sample" />
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-xs text-ink-3">Critical tone, 115% (overflow cap shown)</span>
            <Meter value={115} tone="critical" markers={[80, 100, 110]} max={120} label="Critical sample" />
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-xs text-ink-3">Warning tone, 105%</span>
            <Meter value={105} tone="warning" markers={[80, 100, 110]} max={120} label="Warning sample" />
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-xs text-ink-3">Muted tone, 0%</span>
            <Meter value={0} tone="muted" label="Muted sample" />
          </div>
        </div>
      </Panel>

      <Panel
        title="Availability bars"
        subtitle="The spec's worked examples. The band label is always shown as text next to the colour."
      >
        <div className="grid gap-7 md:grid-cols-2">
          <div className="flex flex-col gap-2">
            <span className="text-xs text-ink-3">PAY, capacity 19.2 h, load 22 h (Over)</span>
            <AvailabilityBar capacityH={19.2} loadH={22} size="lg" />
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-xs text-ink-3">RTL, capacity 12.8 h, load 8 h (Free)</span>
            <AvailabilityBar capacityH={12.8} loadH={8} size="lg" />
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-xs text-ink-3">Total, capacity 32 h, load 30 h (Optimal)</span>
            <AvailabilityBar capacityH={32} loadH={30} size="lg" />
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-xs text-ink-3">Capacity 20 h, load 21 h (Stretched, 105%)</span>
            <AvailabilityBar capacityH={20} loadH={21} size="lg" />
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-xs text-ink-3">Small size, same data as RTL</span>
            <AvailabilityBar capacityH={12.8} loadH={8} size="sm" />
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-xs text-ink-3">No capacity (zero hours), with load</span>
            <AvailabilityBar capacityH={0} loadH={3} size="sm" />
          </div>
        </div>
      </Panel>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Panel title="Phase and status badges" subtitle="Each phase has its own hue and a numbered token; statuses use a glyph: dashed ring = To do, half ring = In progress, check = Done. The text always carries the meaning.">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {STAGES.map((s) => (
                <StageBadge key={s.n} stage={s.n} />
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(Object.keys(STATUS_META) as (keyof typeof STATUS_META)[]).map((status) => (
                <StatusBadge key={status} status={status} />
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink">
              <Chip className="font-mono text-[11px]">PAY-42</Chip>
              Checkout retries
              <StageBadge stage={4} />
              <StatusBadge status="in_progress" />
              <Tag tone="warning">Stale</Tag>
            </div>
          </div>
        </Panel>

        <Panel title="Avatars" subtitle="Initials in a circle. Stacks overlap by 8px and end with a +n chip.">
          <div className="flex flex-wrap items-end gap-5">
            <div className="flex flex-col items-center gap-2 text-xs text-ink-3">
              <Avatar name="Arun Kumar" size="sm" />
              sm
            </div>
            <div className="flex flex-col items-center gap-2 text-xs text-ink-3">
              <Avatar name="Arun Kumar" size="md" />
              md
            </div>
            <div className="flex flex-col items-center gap-2 text-xs text-ink-3">
              <Avatar name="Arun Kumar" size="lg" />
              lg
            </div>
            <div className="flex flex-col items-start gap-2 text-xs text-ink-3">
              <AvatarStack names={SAMPLE_NAMES} max={4} size="md" />
              stack of 6, max 4
            </div>
          </div>
        </Panel>
      </div>

      <Panel title="Definition list" subtitle="Used by the item panel and the teammate update.">
        <DefinitionList
          items={[
            { label: "Assignee", value: "Arun Kumar" },
            { label: "Phase", value: "Development · In progress (3 working days)" },
            { label: "Estimate / left", value: <span className="num">6 h / 4.5 h</span> },
            { label: "Due", value: "Fri 4 Dec" },
          ]}
        />
      </Panel>

      <Panel title="Segmented" subtitle="A single-choice group. Items with href render as links, the rest as buttons.">
        <Segmented
          label="Sample segmented control"
          items={[
            { key: "all", label: "All leads", active: true },
            { key: "priya", label: "Priya Nair", active: false },
            { key: "dev", label: "Dev Shah", active: false },
            { key: "calls", label: "Calls", icon: <CalendarDays />, active: false },
            { key: "people", label: "People", icon: <Users />, active: false },
          ]}
        />
      </Panel>

      <Panel
        title="Data table"
        subtitle="Label-caps headers, hairline rules, tabular numbers on the right."
        padded={false}
      >
        <DataTable label="Sample data table">
          <DataTableHeader>
            <DataTableRow>
              <DataTableHead className="pl-6">Project</DataTableHead>
              <DataTableHead>Client</DataTableHead>
              <DataTableHead>Phase</DataTableHead>
              <DataTableHead numeric>Estimate (h)</DataTableHead>
              <DataTableHead className="pr-6">Flags</DataTableHead>
            </DataTableRow>
          </DataTableHeader>
          <DataTableBody>
            <DataTableRow>
              <DataTableCell className="pl-6">
                <span className="flex items-center gap-2"><Chip className="font-mono text-[11px]">PAY</Chip> Payments revamp</span>
              </DataTableCell>
              <DataTableCell>Northwind</DataTableCell>
              <DataTableCell><StageBadge stage={4} /></DataTableCell>
              <DataTableCell numeric>18.5</DataTableCell>
              <DataTableCell className="pr-6"><Tag tone="warning">Stale</Tag></DataTableCell>
            </DataTableRow>
            <DataTableRow>
              <DataTableCell className="pl-6">
                <span className="flex items-center gap-2"><Chip className="font-mono text-[11px]">RTL</Chip> Retail portal</span>
              </DataTableCell>
              <DataTableCell>Contoso</DataTableCell>
              <DataTableCell><StageBadge stage={6} /></DataTableCell>
              <DataTableCell numeric>4</DataTableCell>
              <DataTableCell className="pr-6"><Tag tone="critical">Blocked</Tag></DataTableCell>
            </DataTableRow>
            <DataTableRow>
              <DataTableCell className="pl-6">
                <span className="flex items-center gap-2"><Chip className="font-mono text-[11px]">OPS</Chip> Internal ops</span>
              </DataTableCell>
              <DataTableCell>Makoitlab</DataTableCell>
              <DataTableCell><span className="flex gap-1.5"><StageBadge stage={7} /><StatusBadge status="done" /></span></DataTableCell>
              <DataTableCell numeric>–</DataTableCell>
              <DataTableCell className="pr-6"><Tag tone="muted">No estimate</Tag></DataTableCell>
            </DataTableRow>
          </DataTableBody>
        </DataTable>
      </Panel>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Panel title="Empty state" subtitle="Centred in a Panel. The action is optional.">
          <EmptyState
            icon={<Activity />}
            title="No history yet."
            body="Changes to this item will appear here."
            action={
              <Button variant="outline" size="sm">
                Add a comment
              </Button>
            }
          />
        </Panel>

        <Panel title="Buttons" subtitle="Primary, outline, ghost and destructive, in default, small and large sizes.">
          <div className="flex flex-wrap items-center gap-2.5">
            <Button>Primary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="destructive">Destructive</Button>
            <Button size="sm">Small</Button>
            <Button size="lg">Large</Button>
          </div>
        </Panel>
      </div>
    </div>
  );
}
