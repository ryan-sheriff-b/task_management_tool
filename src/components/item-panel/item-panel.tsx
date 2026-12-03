import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { ExternalLink, Lock } from "lucide-react";
import { format, parseISO } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { z } from "zod";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { FlagBadges, formatDue } from "@/components/bucket/bucket-list";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { InlineFields } from "@/components/item-panel/inline-fields";
import { Chip, Dot, Tag, type Tone } from "@/components/dash/pill";
import { StageBadge, StatusBadge } from "@/components/dash/stage-badge";
import { ItemStatusButtons } from "@/components/item-status-buttons";
import { EmptyState } from "@/components/dash/empty-state";
import {
  getItem,
  listBlockersForItem,
  listItemEvents,
  listProfileNames,
  type Blocker,
  type ItemEvent,
  type WorkItem,
} from "@/lib/data/items";
import { DataError, listProjectMembers } from "@/lib/data/projects";
import { canEditItem, canManageItem, canResolveBlocker, getViewer } from "@/lib/data/viewer";
import { getHolidaySet } from "@/lib/data/holidays";
import { COMPANY_TIME_ZONE, companyToday, dueDateRange } from "@/lib/domain/dates";
import { blockerAgeDays, dateIn, daysInStage, flagsFor } from "@/lib/domain/flags";
import { timeInStages, type StageSegment } from "@/lib/domain/time-in-stage";
import { workingDaysBetween } from "@/lib/domain/working-days";
import { STAGES, isOpen, stageName, statusName } from "@/lib/domain/stages";
import {
  addItemComment,
  raiseBlocker,
  resolveBlocker,
} from "@/app/(app)/items/actions";
import { ItemSheet, ItemSheetSkeleton } from "./item-sheet";
import { DeleteItemButton } from "./delete-item-button";
import { TASK_DESCRIPTION_MAX } from "@/lib/validation/setup";
import { EXTERNAL_REF_MAX, externalRefLabel, externalRefUrl } from "@/lib/domain/external-ref";
import { cn } from "@/lib/utils";
import { SubmitButton } from "@/components/submit-button";

// Item panel (FR-HIST-01/02/04, FR-BLK-01/02): opened with `?item=<id>` on any page.
// Render <ItemPanelFromParams searchParams={…} /> once per page.

const BLOCKER_CATEGORIES = ["dependency", "environment", "access", "requirement", "client", "technical", "other"] as const;

// History filters (`?hist=`), kept alongside `?item=` and the page's own parameters.
export const HISTORY_FILTERS = {
  all: { label: "All", types: null },
  stage: { label: "Phase & status", types: ["created", "stage_changed", "status_changed", "closed", "reopened"] },
  effort: { label: "Effort", types: ["estimate_changed", "remaining_changed", "due_changed"] },
  blockers: { label: "Blockers", types: ["blocker_raised", "blocker_resolved"] },
  assignee: { label: "Assignee", types: ["assignee_changed", "picked_today"] },
  details: { label: "Details", types: ["title_changed", "type_changed", "external_ref_changed", "description_changed"] },
} as const satisfies Record<string, { label: string; types: readonly string[] | null }>;

export type HistoryFilter = keyof typeof HISTORY_FILTERS;

function isHistoryFilter(value: string | undefined): value is HistoryFilter {
  return value !== undefined && Object.hasOwn(HISTORY_FILTERS, value);
}

type Params = Record<string, string | string[] | undefined>;

export async function ItemPanelFromParams({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const raw = Array.isArray(params.item) ? params.item[0] : params.item;
  const parsed = z.uuid().safeParse(raw);
  if (!parsed.success) return null;
  const histRaw = Array.isArray(params.hist) ? params.hist[0] : params.hist;
  const hist: HistoryFilter = isHistoryFilter(histRaw) ? histRaw : "all";
  // Plain string params of the current page, so filter links keep e.g. ?lead= and ?tab=.
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string") query[key] = value;
  }
  return (
    <Suspense fallback={<ItemSheetSkeleton />}>
      <SafeItemPanel itemId={parsed.data} hist={hist} query={query} />
    </Suspense>
  );
}

type PanelProps = { itemId: string; hist: HistoryFilter; query: Record<string, string> };

/** A failed panel load shows a message in the sheet instead of breaking the whole page. */
async function SafeItemPanel(props: PanelProps) {
  let panel: Awaited<ReturnType<typeof ItemPanel>> | null = null;
  let failed = false;
  try {
    panel = await ItemPanel(props);
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    failed = true;
  }
  if (failed) {
    return (
      <ItemSheet title="Could not load this item" description="Please close the panel and try again.">
        <div className="p-6">
          <EmptyState title="Something went wrong while loading the item." body="Close this panel and open it again." />
        </div>
      </ItemSheet>
    );
  }
  return panel;
}

async function ItemPanel({ itemId, hist, query }: PanelProps) {
  // Independent loads run together: each round trip to the database costs real time.
  const [viewer, item] = await Promise.all([getViewer(), getItem(itemId)]);
  if (!item) {
    return (
      <ItemSheet title="Item not available" description="It does not exist, or you do not have access to it.">
        <div className="p-6">
          <EmptyState title="Close this panel to continue." />
        </div>
      </ItemSheet>
    );
  }

  const today = companyToday();
  const editable = canEditItem(viewer, item);
  const manageable = canManageItem(viewer, item);
  const [events, blockers, members, holidays] = await Promise.all([
    listItemEvents(item.id),
    listBlockersForItem(item.id),
    manageable ? listProjectMembers(item.projectId) : Promise.resolve([]),
    getHolidaySet(),
  ]);
  const names = await listProfileNames(
    events.flatMap((e) =>
      [e.before?.assignee_id, e.after?.assignee_id, e.after?.owner_id].filter((v): v is string => typeof v === "string"),
    ),
  );
  // Working days skip weekends and company holidays (FR-TEAM-04).
  const flags = flagsFor(item, { staleDays: item.staleDays }, today, COMPANY_TIME_ZONE, holidays);
  const days = daysInStage(item.stageSince, today, COMPANY_TIME_ZONE, holidays);
  const openBlockers = blockers.filter((b) => b.resolvedAt === null);

  // Phase history, oldest first: the created phase, then every move (FR-HIST-03). Completing a
  // task ends its current segment (8 = boundary only); reopening starts a new one in its phase.
  const chronological = [...events].reverse();
  const stageEntries = chronological.flatMap((e) =>
    e.eventType === "created" || e.eventType === "stage_changed" || e.eventType === "reopened"
      ? [{ stage: Number(e.after?.stage ?? 1), at: e.at }]
      : e.eventType === "closed"
        ? [{ stage: 8, at: e.at }]
        : [],
  );
  // History older than the 200 loaded events: start the strip at the current phase.
  const entries = stageEntries.length > 0 ? stageEntries : [{ stage: item.stage, at: item.stageSince }];
  const segments = timeInStages(
    entries,
    today,
    COMPANY_TIME_ZONE,
    blockers.map((b) => ({ raisedAt: b.raisedAt, resolvedAt: b.resolvedAt })),
    holidays,
    isOpen(item.status) ? null : item.closedAt,
  );

  const filter = HISTORY_FILTERS[hist];
  // One hours field: "remaining" changes mirror estimate changes (or Done/Reopen), so they are not listed.
  const visible = events.filter((e) => e.eventType !== "remaining_changed");
  const shown = filter.types ? visible.filter((e) => (filter.types as readonly string[]).includes(e.eventType)) : visible;
  const context: SentenceContext = {
    names,
    timeZone: COMPANY_TIME_ZONE,
    holidays,
    displayTimeZone: viewer.timezone,
    stageEntryBefore: (at) => [...chronological].reverse().find((e) => isStageEvent(e) && e.at < at)?.at ?? null,
    blockerRaisedAt: (id) => blockers.find((b) => b.id === id)?.raisedAt ?? null,
  };

  return (
    <ItemSheet title={`${item.key} ${item.title}`} description={`${item.projectName} · ${stageName(item.stage)} · ${statusName(item.status)}`}>
      <div className="flex flex-col gap-7 p-6">
        {!editable ? (
          <p role="note" className="flex items-start gap-2.5 rounded-[10px] border border-border bg-control p-3.5 text-[13px] text-ink-2">
            <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ink-3" />
            <span>
              <strong className="font-medium text-ink">View only</strong> · only the task&apos;s assignee, a Lead of this
              project or a system admin can change it.
            </span>
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <Chip className="font-mono text-xs">{item.key}</Chip>
          <StageBadge stage={item.stage} />
          <StatusBadge status={item.status} />
          <FlagBadges flags={flags} />
        </div>
        {editable ? <ItemStatusButtons itemId={item.id} itemKey={item.key} status={item.status} /> : null}

        <InlineFields
          itemId={item.id}
          rows={[
            ...(manageable
              ? [{ key: "title", label: "Title", display: item.title, field: "title" as const, value: item.title, input: { kind: "text" as const, maxLength: 300, required: true } }]
              : []),
            {
              key: "description",
              label: "Description",
              display: item.description ? (
                <span className="block max-h-60 overflow-y-auto leading-relaxed">{item.description}</span>
              ) : (
                <span className="text-ink-3">{editable ? "Add a description" : "No description"}</span>
              ),
              ...(editable && !item.projectArchived
                ? {
                    field: "description" as const,
                    value: item.description ?? "",
                    input: { kind: "textarea" as const, maxLength: TASK_DESCRIPTION_MAX },
                  }
                : {}),
            },
            { key: "project", label: "Project", display: `${item.projectKey} · ${item.projectName}` },
            {
              key: "assignee",
              label: "Assignee",
              display: item.assigneeName ?? "Unassigned",
              ...(manageable
                ? {
                    field: "assigneeId" as const,
                    value: item.assigneeId ?? "",
                    input: {
                      kind: "select" as const,
                      options: [{ value: "", label: "Unassigned" }, ...members.map((m) => ({ value: m.userId, label: m.name }))],
                    },
                  }
                : {}),
            },
            {
              key: "type",
              label: "Type",
              display: <span className="capitalize">{item.type}</span>,
              ...(manageable
                ? {
                    field: "type" as const,
                    value: item.type,
                    input: {
                      kind: "select" as const,
                      options: [
                        { value: "story", label: "Story" },
                        { value: "bug", label: "Bug" },
                        { value: "task", label: "Task" },
                        { value: "support", label: "Support" },
                      ],
                    },
                  }
                : {}),
            },
            {
              key: "stage",
              label: "Phase",
              display: <StageBadge stage={item.stage} />,
              ...(editable
                ? {
                    field: "stage" as const,
                    value: String(item.stage),
                    input: { kind: "select" as const, options: STAGES.map((st) => ({ value: String(st.id), label: `${st.id} · ${st.name}` })) },
                  }
                : {}),
            },
            {
              key: "status",
              label: "Status",
              display: <StatusBadge status={item.status} />,
              ...(editable
                ? {
                    field: "status" as const,
                    value: item.status,
                    input: {
                      kind: "select" as const,
                      options: [
                        { value: "todo", label: "To do" },
                        { value: "in_progress", label: "In progress" },
                        { value: "done", label: "Done" },
                      ],
                    },
                  }
                : {}),
            },
            {
              key: "estimate",
              label: "Estimate",
              display: (
                <span className="num">
                  {item.estimateH === null ? `– (project default ${item.defaultEstimateH} h used)` : `${item.estimateH} h`}
                </span>
              ),
              ...(editable ? { field: "estimateH" as const, value: item.estimateH === null ? "" : String(item.estimateH), input: { kind: "number" as const } } : {}),
            },
            {
              key: "due",
              label: "Due",
              display: formatDue(item.dueDate),
              ...(editable ? { field: "dueDate" as const, value: item.dueDate ?? "", input: { kind: "date" as const, today, ...dueDateRange(today) } } : {}),
            },
            isOpen(item.status)
              ? { key: "days", label: "Days in phase", display: `${days} working day${days === 1 ? "" : "s"}` }
              : { key: "completed", label: "Completed", display: item.closedAt ? format(new TZDate(item.closedAt, viewer.timezone), "d MMM yyyy") : "–" },
            ...(manageable || item.externalRef
              ? [
                  {
                    key: "externalRef",
                    label: "External ref",
                    display: <ExternalRef value={item.externalRef} />,
                    interactiveDisplay: true,
                    ...(manageable
                      ? { field: "externalRef" as const, value: item.externalRef ?? "", input: { kind: "text" as const, maxLength: EXTERNAL_REF_MAX } }
                      : {}),
                  },
                ]
              : []),
          ]}
        />
        {editable ? <p className="-mt-4 text-xs leading-relaxed text-ink-3">
            Hover a value and click the pencil to edit it. The estimate counts toward the assignee&apos;s load in the week
            the task is due (this week if it has no due date or is overdue), and drops to 0 when the task is Done.
          </p> : null}

        <StageStrip segments={segments} />

        <BlockersBlock item={item} blockers={blockers} open={openBlockers} today={today} timeZone={COMPANY_TIME_ZONE} holidays={holidays}
          canResolve={(b) => canResolveBlocker(viewer, item, b)} />

        <section className="flex flex-col gap-3">
          <SectionLabel>History timeline · newest first</SectionLabel>
          <HistoryFilterChips active={hist} query={query} />
          {editable ? (
            <ActionForm action={addItemComment} label={`Comment on ${item.key}`} className="flex flex-col gap-2">
              <input type="hidden" name="itemId" value={item.id} />
              <Textarea name="comment" required maxLength={2000} aria-label="Comment" placeholder="Add a comment" rows={2} />
              <SubmitButton variant="outline" size="sm" className="self-start">
                Add comment
              </SubmitButton>
            </ActionForm>
          ) : null}
          <Timeline events={shown} context={context} />
          <p className="border-t border-border pt-3 text-xs text-ink-3">
            Comments can be added by the assignee or a project lead. Events cannot be edited; they are removed
            only if the task itself is deleted.
          </p>
        </section>

        {/* Permanent delete: the project's Lead or a system admin, not in an archived project (migration 0031). */}
        {manageable && !item.projectArchived ? (
          <section className="flex flex-col gap-3 rounded-[10px] border border-[color-mix(in_srgb,var(--critical)_35%,transparent)] p-4">
            <SectionLabel>Danger zone</SectionLabel>
            <p className="text-xs text-ink-2">
              Deleting removes this task, its history, comments and blockers for everyone. It cannot be undone.
            </p>
            <DeleteItemButton
              itemId={item.id}
              itemKey={item.key}
              title={item.title}
              historyCount={events.length}
              blockerCount={blockers.length}
            />
          </section>
        ) : null}
      </div>
    </ItemSheet>
  );
}

// ---------------------------------------------------------------------------
// Time in each phase (FR-HIST-03)
// ---------------------------------------------------------------------------
function daysText(n: number, current: boolean): string {
  if (n === 0) return current ? "Entered today" : "Same day";
  return `${n} working day${n === 1 ? "" : "s"}`;
}

/**
 * Phase history (FR-HIST-03) as an info list, oldest first: each phase the task passed through,
 * how many working days it spent there (with blocked days), and which phase it is in now.
 * The thin bar shows each phase's share of the total time.
 */
function StageStrip({ segments }: { segments: StageSegment[] }) {
  if (segments.length === 0) return null;
  const total = segments.reduce((sum, s) => sum + s.workingDays, 0);
  const longest = Math.max(1, ...segments.map((s) => s.workingDays));
  return (
    <section className="flex flex-col gap-3">
      <SectionLabel>Phase history</SectionLabel>
      <div className="rounded-[10px] border border-border bg-control/40">
        <p className="num border-b border-border px-4 py-2.5 text-xs text-ink-3">
          {segments.length === 1
            ? `In this phase only · ${daysText(total, true).toLowerCase()}`
            : `${total} working day${total === 1 ? "" : "s"} across ${segments.length} phase visits · oldest first`}
        </p>
        <ol aria-label="Time in each phase, oldest first" className="flex flex-col divide-y divide-border">
          {segments.map((segment, index) => (
            <li key={index} className="flex flex-col gap-1.5 px-4 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  {segment.stage === 8 ? (
                    <span className="text-[13px] font-medium text-ink">Completed</span>
                  ) : (
                    <StageBadge stage={segment.stage} />
                  )}
                  {segment.current ? (
                    <Tag tone="info" dot>Current</Tag>
                  ) : null}
                </span>
                <span className="num text-xs text-ink-2">
                  {daysText(segment.workingDays, segment.current)}
                  {segment.blockedDays > 0 ? (
                    <span className="font-medium text-warning"> · {segment.blockedDays} blocked</span>
                  ) : null}
                </span>
              </div>
              <div aria-hidden="true" className={cn("h-1 w-full overflow-hidden rounded-full bg-track", `tone-phase-${Math.min(Math.max(segment.stage, 1), 7)}`)}>
                <div
                  className={segment.current ? "h-full rounded-full bg-(--tone)" : "h-full rounded-full bg-(--tone) opacity-55"}
                  style={{ width: `${segment.workingDays === 0 ? 2 : (segment.workingDays / longest) * 100}%` }}
                />
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function HistoryFilterChips({ active, query }: { active: HistoryFilter; query: Record<string, string> }) {
  return (
    <nav aria-label="Filter history" className="flex flex-wrap gap-1.5">
      {(Object.keys(HISTORY_FILTERS) as HistoryFilter[]).map((key) => {
        const params = new URLSearchParams(query);
        if (key === "all") params.delete("hist");
        else params.set("hist", key);
        const isActive = key === active;
        return (
          <Link
            key={key}
            href={`?${params.toString()}`}
            scroll={false}
            aria-current={isActive ? "true" : undefined}
            className={
              isActive
                ? "rounded-full bg-ink px-3 py-1 text-xs font-medium text-card"
                : "rounded-full border border-border px-3 py-1 text-xs font-medium text-ink-2 hover:border-border-hover hover:text-ink"
            }
          >
            {HISTORY_FILTERS[key].label}
          </Link>
        );
      })}
    </nav>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <h3 className="flex items-center gap-3 label-caps">
      <span>{children}</span>
      <span aria-hidden="true" className="h-px flex-1 bg-border" />
    </h3>
  );
}

function BlockersBlock({
  item,
  blockers,
  open,
  today,
  timeZone,
  holidays,
  canResolve,
}: {
  item: WorkItem;
  blockers: Blocker[];
  open: Blocker[];
  today: string;
  timeZone: string;
  holidays: ReadonlySet<string>;
  /** UX mirror of private.can_manage_blocker (0029); the database decides. */
  canResolve: (blocker: Blocker) => boolean;
}) {
  const resolved = blockers.filter((b) => b.resolvedAt !== null);
  return (
    <section className="flex flex-col gap-3">
      <SectionLabel>Blockers</SectionLabel>
      {open.length === 0 ? <p className="text-[13px] text-ink-3">No open blockers.</p> : null}
      <ul className="flex flex-col gap-2.5">
        {open.map((b) => {
          const age = blockerAgeDays(b.raisedAt, today, timeZone, holidays);
          return (
            <li key={b.id} className="flex flex-col gap-2.5 rounded-[10px] border border-border bg-control p-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <Tag tone={age >= 1 ? "critical" : "muted"}>
                  {age} working day{age === 1 ? "" : "s"} old
                </Tag>
                <span className="text-xs capitalize text-ink-3">{b.category}</span>
              </div>
              <p className="text-[13px] text-ink">{b.description}</p>
              <p className="text-xs text-ink-3">
                Raised by {b.raisedByName ?? "unknown"}
              </p>
              {canResolve(b) ? (
                <ActionForm action={resolveBlocker} label={`Resolve blocker on ${item.key}`} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="blockerId" value={b.id} />
                  <Input name="note" maxLength={1000} placeholder="Resolution note (optional)" aria-label="Resolution note" className="min-w-[12rem] flex-1" />
                  <SubmitButton variant="outline" size="sm">
                    Resolve
                  </SubmitButton>
                </ActionForm>
              ) : (
                <p className="text-xs text-ink-3">
                  Can be resolved by the person who raised it, the task&apos;s assignee or a project Lead.
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {/* No new blockers on tasks of an archived project (migration 0023); old ones can be resolved. */}
      {isOpen(item.status) && !item.projectArchived ? (
        <ActionForm action={raiseBlocker} label={`Raise a blocker on ${item.key}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <input type="hidden" name="itemId" value={item.id} />
          <Field label="New blocker" className="col-span-2">
            <Input name="description" required maxLength={1000} />
          </Field>
          <Field label="Category">
            <NativeSelect name="category" defaultValue="dependency">
              {BLOCKER_CATEGORIES.map((c) => (
                <option key={c} value={c} className="capitalize">
                  {c}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <SubmitButton variant="destructive" size="default">
            Raise blocker
          </SubmitButton>
        </ActionForm>
      ) : null}
      {resolved.length > 0 ? (
        <p className="text-xs text-ink-3">{resolved.length} resolved blocker(s) are listed in the history.</p>
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Timeline (newest first): "<actor> <verb> <from> → <to> · <detail>"
// ---------------------------------------------------------------------------
function value(v: unknown): string {
  if (v === null || v === undefined || v === "") return "–";
  return String(v);
}

/** "story" → "Story" (item types are stored lower case). */
function typeName(v: unknown): string {
  const text = value(v);
  return text === "–" ? text : text.charAt(0).toUpperCase() + text.slice(1);
}

function shortDate(v: unknown): string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? format(parseISO(v), "d MMM") : value(v);
}

function hours(v: unknown): string {
  return v === null || v === undefined || v === "" ? "–" : `${v} h`;
}

function isStageEvent(e: ItemEvent): boolean {
  return ["created", "stage_changed", "closed", "reopened"].includes(e.eventType);
}

/** Phase a status event happened in: `after.stage`, except old closes into the retired stage 8. */
function phaseOf(b: Record<string, unknown>, a: Record<string, unknown>): string {
  const after = Number(a.stage);
  return stageName(after >= 1 && after <= 7 ? after : Number(b.stage));
}

type SentenceContext = {
  names: Map<string, string>;
  /** Business time zone: day counts in sentences ("after 3 days") use it with the holidays. */
  timeZone: string;
  holidays: ReadonlySet<string>;
  /** The viewer's own time zone, only for showing clock times. */
  displayTimeZone: string;
  /** When the item entered the phase it is leaving at `at`. */
  stageEntryBefore: (at: string) => string | null;
  blockerRaisedAt: (blockerId: string) => string | null;
};

type EventView = {
  tone: Tone;
  verb: string;
  from?: string;
  to?: string;
  /** Quiet trailing detail after a "·". */
  detail?: string;
  /** Free text on its own line (comments, notes). */
  note?: string;
};

function daysLabel(n: number): string {
  return `${n} working day${n === 1 ? "" : "s"}`;
}

/** How one history row reads (FR-HIST-04). Tone: phase moves blue, completed/resolved green, raised red, others grey. */
export function eventView(e: ItemEvent, ctx: SentenceContext): EventView {
  const b = e.before ?? {};
  const a = e.after ?? {};
  const person = (id: unknown) => (typeof id === "string" ? (ctx.names.get(id) ?? "someone") : "nobody");
  const daysSince = (from: string | null) =>
    from ? workingDaysBetween(dateIn(from, ctx.timeZone), dateIn(e.at, ctx.timeZone), ctx.holidays) : null;

  switch (e.eventType) {
    case "created": {
      const parts = [stageName(Number(a.stage ?? 1))];
      if (a.estimate_h !== null && a.estimate_h !== undefined) parts.push(`estimate ${hours(a.estimate_h)}`);
      if (a.due_date) parts.push(`due ${shortDate(a.due_date)}`);
      return { tone: "muted", verb: "created the item", detail: parts.join(" · ") };
    }
    case "stage_changed": {
      const spent = daysSince(ctx.stageEntryBefore(e.at));
      return {
        tone: "info",
        verb: "moved phase",
        from: stageName(Number(b.stage)),
        to: stageName(Number(a.stage)),
        detail: spent !== null ? `after ${daysLabel(spent)}` : undefined,
      };
    }
    case "status_changed":
      return {
        tone: "info",
        verb: a.status === "in_progress" ? "started the task" : a.status === "todo" ? "moved back to To do" : "changed the status",
        detail: phaseOf(b, a),
      };
    case "closed": {
      const spent = daysSince(ctx.stageEntryBefore(e.at));
      return {
        tone: "good",
        verb: `completed the task in ${phaseOf(b, a)}`,
        detail: spent !== null ? `after ${daysLabel(spent)} in the phase` : undefined,
      };
    }
    case "reopened":
      return { tone: "warning", verb: "reopened the task", detail: stageName(Number(a.stage)) };
    case "assignee_changed":
      return {
        tone: "muted",
        verb: "changed assignee",
        from: b.assignee_id ? person(b.assignee_id) : "Unassigned",
        to: a.assignee_id ? person(a.assignee_id) : "Unassigned",
      };
    case "estimate_changed":
      return { tone: "muted", verb: "changed the estimate", from: hours(b.estimate_h), to: hours(a.estimate_h) };
    case "remaining_changed":
      return { tone: "muted", verb: "changed remaining hours", from: hours(b.remaining_h), to: hours(a.remaining_h) };
    case "due_changed":
      return { tone: "muted", verb: "changed the due date", from: shortDate(b.due_date), to: shortDate(a.due_date) };
    case "title_changed":
      return { tone: "muted", verb: "renamed the item", from: value(b.title), to: value(a.title) };
    case "type_changed":
      return { tone: "muted", verb: "changed the type", from: typeName(b.type), to: typeName(a.type) };
    case "description_changed":
      return {
        tone: "muted",
        verb: a.description ? (b.description ? "edited the description" : "added a description") : "removed the description",
      };
    case "external_ref_changed":
      return {
        tone: "muted",
        verb: "changed the external reference",
        from: b.external_ref ? value(b.external_ref) : "none",
        to: a.external_ref ? value(a.external_ref) : "none",
      };
    case "blocker_raised": {
      const detail = [String(a.category ?? "other"), a.owner_id ? `owner ${person(a.owner_id)}` : null]
        .filter(Boolean)
        .join(" · ");
      return { tone: "critical", verb: `raised blocker ${value(a.description)}`, detail };
    }
    case "blocker_resolved": {
      const open = daysSince(typeof b.blocker_id === "string" ? ctx.blockerRaisedAt(b.blocker_id) : null);
      return {
        tone: "good",
        verb: `resolved blocker ${value(b.description)}`,
        note: a.note ? `Note: “${value(a.note)}”` : undefined,
        detail: open !== null ? `open ${daysLabel(open)}` : undefined,
      };
    }
    case "picked_today":
      return { tone: "muted", verb: "picked this as a Today item in the daily update" };
    case "comment":
      return { tone: "muted", verb: "commented", note: e.comment ?? "" };
    case "synced":
      return { tone: "muted", verb: "synced the item" };
    default:
      return { tone: "muted", verb: e.eventType };
  }
}

function Timeline({ events, context }: { events: ItemEvent[]; context: SentenceContext }) {
  if (events.length === 0) return <EmptyState title="No history for this filter." className="py-6" />;
  return (
    <ol
      aria-label="History, newest first"
      className="relative flex flex-col gap-4 pl-7 before:absolute before:top-2 before:bottom-2 before:left-[7px] before:w-px before:bg-border"
    >
      {events.map((e) => {
        const view = eventView(e, context);
        return (
          <li key={e.id} className="relative flex min-w-0 flex-col gap-1">
            <span aria-hidden="true" className="absolute top-[3px] -left-7 grid size-4 place-items-center rounded-full bg-card">
              <Dot tone={view.tone} />
            </span>
            <span className="num text-xs text-ink-3">{format(new TZDate(e.at, context.displayTimeZone), "d MMM · HH:mm")}</span>
            <p className="text-[13px] leading-relaxed text-ink-2">
              <strong className="font-semibold text-ink">{e.actorName ?? "System"}</strong> {view.verb}
              {view.from !== undefined || view.to !== undefined ? (
                <>
                  {" "}
                  <span className="text-ink-3">{view.from ?? "–"}</span> <span aria-hidden="true">→</span>
                  <span className="sr-only">to</span> <strong className="font-semibold text-ink">{view.to ?? "–"}</strong>
                </>
              ) : null}
              {view.detail ? <span className="text-ink-3"> · {view.detail}</span> : null}
            </p>
            {view.note ? (
              <p className={e.eventType === "comment" ? "text-[13px] whitespace-pre-wrap text-ink italic" : "text-xs text-ink-3"}>
                {view.note}
              </p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * External reference: a web address opens in a new tab (http/https only, see externalRefUrl);
 * a ticket id such as "JIRA-123" is shown as text.
 */
function ExternalRef({ value }: { value: string | null }) {
  if (!value) return <span className="text-ink-3">–</span>;
  const url = externalRefUrl(value);
  if (!url) return <span className="font-mono text-[12px]">{value}</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      title={url}
      className="inline-flex max-w-full items-center gap-1.5 font-medium text-focus underline-offset-4 hover:underline"
    >
      <span className="truncate">{externalRefLabel(url)}</span>
      <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}
