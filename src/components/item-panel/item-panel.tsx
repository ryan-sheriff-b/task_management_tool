import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import { format, parseISO } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { z } from "zod";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { FlagBadges, formatDue } from "@/components/bucket/bucket-list";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DefinitionList } from "@/components/dash/definition-list";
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
import { canEditItem, canManageItem, getViewer } from "@/lib/data/viewer";
import { todayIn } from "@/lib/domain/dates";
import { blockerAgeDays, dateIn, daysInStage, flagsFor } from "@/lib/domain/flags";
import { timeInStages, type StageSegment } from "@/lib/domain/time-in-stage";
import { workingDaysBetween } from "@/lib/domain/working-days";
import { STAGES, isOpen, stageName, statusName } from "@/lib/domain/stages";
import {
  addItemComment,
  raiseBlocker,
  resolveBlocker,
  setItemRemaining,
  setItemStage,
  setItemStatus,
  updateItem,
} from "@/app/(app)/items/actions";
import { ItemSheet, ItemSheetSkeleton } from "./item-sheet";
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

  const today = todayIn(viewer.timezone);
  const editable = canEditItem(viewer, item);
  const manageable = canManageItem(viewer, item);
  const [events, blockers, members] = await Promise.all([
    listItemEvents(item.id),
    listBlockersForItem(item.id),
    manageable ? listProjectMembers(item.projectId) : Promise.resolve([]),
  ]);
  const names = await listProfileNames(
    events.flatMap((e) =>
      [e.before?.assignee_id, e.after?.assignee_id, e.after?.owner_id].filter((v): v is string => typeof v === "string"),
    ),
  );
  const flags = flagsFor(item, { staleDays: item.staleDays }, today, viewer.timezone);
  const days = daysInStage(item.stageSince, today, viewer.timezone);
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
    viewer.timezone,
    blockers.map((b) => ({ raisedAt: b.raisedAt, resolvedAt: b.resolvedAt })),
    undefined,
    isOpen(item.status) ? null : item.closedAt,
  );

  const filter = HISTORY_FILTERS[hist];
  const shown = filter.types ? events.filter((e) => (filter.types as readonly string[]).includes(e.eventType)) : events;
  const context: SentenceContext = {
    names,
    timeZone: viewer.timezone,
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
              <strong className="font-medium text-ink">View only</strong> · this item belongs to a teammate. Only the
              assignee, team lead or project admin can change it.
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

        <DefinitionList
          items={[
            { label: "Project", value: `${item.projectKey} · ${item.projectName}` },
            { label: "Assignee", value: item.assigneeName ?? "Unassigned" },
            { label: "Type", value: <span className="capitalize">{item.type}</span> },
            {
              label: "Estimate / remaining",
              value: <span className="num">{item.estimateH ?? "–"} h / {item.remainingH ?? "–"} h</span>,
            },
            { label: "Due", value: formatDue(item.dueDate) },
            isOpen(item.status)
              ? { label: "Days in phase", value: `${days} working day${days === 1 ? "" : "s"}` }
              : { label: "Completed", value: item.closedAt ? format(new TZDate(item.closedAt, viewer.timezone), "d MMM yyyy") : "–" },
            ...(item.externalRef ? [{ label: "External ref", value: item.externalRef }] : []),
          ]}
        />

        <StageStrip segments={segments} />

        {editable && !manageable ? <QuickControls item={item} /> : null}
        {manageable ? <FullEditForm item={item} members={members} /> : null}

        <BlockersBlock item={item} blockers={blockers} open={openBlockers} today={today} timeZone={viewer.timezone} />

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
            Comments can be added by the assignee, team lead or project admin. Events are permanent and cannot be
            edited or deleted.
          </p>
        </section>
      </div>
    </ItemSheet>
  );
}

// ---------------------------------------------------------------------------
// Time in each phase (FR-HIST-03)
// ---------------------------------------------------------------------------
function StageStrip({ segments }: { segments: StageSegment[] }) {
  if (segments.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <SectionLabel>Time in each phase (working days)</SectionLabel>
      <ol aria-label="Time in each phase, oldest first" className="flex flex-wrap gap-1">
        {segments.map((segment, index) => (
          <li
            key={index}
            // Width follows the days spent (at least one day's worth so short phases stay readable).
            style={{ flexGrow: Math.max(segment.workingDays, 1), flexBasis: "5.5rem" }}
            className={
              segment.current
                ? "rounded-[7px] bg-focus px-2.5 py-2 text-center text-xs font-semibold text-white"
                : "rounded-[7px] bg-control px-2.5 py-2 text-center text-xs font-medium text-ink-2"
            }
          >
            {stageName(segment.stage)} {segment.workingDays} d
            {segment.blockedDays > 0 ? ` (${segment.blockedDays} blocked)` : ""}
            {segment.current ? " · now" : ""}
          </li>
        ))}
      </ol>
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

function QuickControls({ item }: { item: WorkItem }) {
  return (
    <section className="flex flex-col gap-3">
      <SectionLabel>Quick update</SectionLabel>
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
        <ActionForm action={setItemStage} label={`Phase of ${item.key}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <input type="hidden" name="itemId" value={item.id} />
          <Field label="Phase">
            <NativeSelect name="stage" defaultValue={String(item.stage)}>
              {STAGES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} · {s.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <SubmitButton size="default">
            Set phase
          </SubmitButton>
        </ActionForm>
        <ActionForm action={setItemStatus} label={`Status of ${item.key}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <input type="hidden" name="itemId" value={item.id} />
          <Field label="Status">
            <StatusSelect defaultValue={item.status} />
          </Field>
          <SubmitButton variant="outline">
            Set status
          </SubmitButton>
        </ActionForm>
        <ActionForm action={setItemRemaining} label={`Hours left on ${item.key}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <input type="hidden" name="itemId" value={item.id} />
          <Field label="Hours left">
            <Input name="remainingH" type="number" min="0" step="0.25" defaultValue={item.remainingH ?? ""} />
          </Field>
          <SubmitButton variant="outline">
            Save hours
          </SubmitButton>
        </ActionForm>
      </div>
    </section>
  );
}

function FullEditForm({ item, members }: { item: WorkItem; members: { userId: string; name: string }[] }) {
  return (
    <section className="flex flex-col gap-3">
      <SectionLabel>Edit item</SectionLabel>
      <ActionForm action={updateItem} label={`Edit ${item.key}`} className="grid grid-cols-2 items-end gap-3">
        <input type="hidden" name="itemId" value={item.id} />
        <Field label="Title" className="col-span-2">
          <Input name="title" defaultValue={item.title} required maxLength={300} />
        </Field>
        <Field label="Type">
          <NativeSelect name="type" defaultValue={item.type}>
            <option value="story">Story</option>
            <option value="bug">Bug</option>
            <option value="task">Task</option>
            <option value="support">Support</option>
          </NativeSelect>
        </Field>
        <Field label="Assignee">
          <NativeSelect name="assigneeId" defaultValue={item.assigneeId ?? ""}>
            <option value="">Unassigned</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Phase">
          <NativeSelect name="stage" defaultValue={String(item.stage)}>
            {STAGES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id} · {s.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Status">
          <StatusSelect defaultValue={item.status} />
        </Field>
        <Field label="Estimate (h)">
          <Input name="estimateH" type="number" min="0" step="0.25" defaultValue={item.estimateH ?? ""} />
        </Field>
        <Field label="Hours left">
          <Input name="remainingH" type="number" min="0" step="0.25" defaultValue={item.remainingH ?? ""} />
        </Field>
        <Field label="Due date">
          <Input name="dueDate" type="date" defaultValue={item.dueDate ?? ""} />
        </Field>
        <Field label="External ref">
          <Input name="externalRef" defaultValue={item.externalRef ?? ""} maxLength={100} />
        </Field>
        <SubmitButton className="col-span-2 mt-1">
          Save item
        </SubmitButton>
      </ActionForm>
    </section>
  );
}

function BlockersBlock({
  item,
  blockers,
  open,
  today,
  timeZone,
}: {
  item: WorkItem;
  blockers: Blocker[];
  open: Blocker[];
  today: string;
  timeZone: string;
}) {
  const resolved = blockers.filter((b) => b.resolvedAt !== null);
  return (
    <section className="flex flex-col gap-3">
      <SectionLabel>Blockers</SectionLabel>
      {open.length === 0 ? <p className="text-[13px] text-ink-3">No open blockers.</p> : null}
      <ul className="flex flex-col gap-2.5">
        {open.map((b) => {
          const age = blockerAgeDays(b.raisedAt, today, timeZone);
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
                {b.ownerName ? ` · owner ${b.ownerName}` : ""}
              </p>
              <ActionForm action={resolveBlocker} label={`Resolve blocker on ${item.key}`} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="blockerId" value={b.id} />
                <Input name="note" maxLength={1000} placeholder="Resolution note (optional)" aria-label="Resolution note" className="min-w-[12rem] flex-1" />
                <SubmitButton variant="outline" size="sm">
                  Resolve
                </SubmitButton>
              </ActionForm>
            </li>
          );
        })}
      </ul>
      {isOpen(item.status) ? (
        <ActionForm action={raiseBlocker} label={`Raise a blocker on ${item.key}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <input type="hidden" name="itemId" value={item.id} />
          <input type="hidden" name="ownerId" value="" />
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
  timeZone: string;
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
    from ? workingDaysBetween(dateIn(from, ctx.timeZone), dateIn(e.at, ctx.timeZone)) : null;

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
            <span className="num text-xs text-ink-3">{format(new TZDate(e.at, context.timeZone), "d MMM · HH:mm")}</span>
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

function StatusSelect({ defaultValue }: { defaultValue: string }) {
  return (
    <NativeSelect name="status" defaultValue={defaultValue}>
      <option value="todo">To do</option>
      <option value="in_progress">In progress</option>
      <option value="done">Done</option>
    </NativeSelect>
  );
}
