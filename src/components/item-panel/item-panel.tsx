import { Suspense, type ReactNode } from "react";
import { format } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { z } from "zod";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { FlagBadges, formatDue } from "@/components/bucket/bucket-list";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DefinitionList } from "@/components/dash/definition-list";
import { Chip, Dot, Tag, type Tone } from "@/components/dash/pill";
import { StageBadge, type StageNumber } from "@/components/dash/stage-badge";
import { EmptyState } from "@/components/dash/empty-state";
import {
  getItem,
  listBlockersForItem,
  listItemEvents,
  type Blocker,
  type ItemEvent,
  type WorkItem,
} from "@/lib/data/items";
import { DataError, listProjectMembers } from "@/lib/data/projects";
import { canEditItem, canManageItem, getViewer } from "@/lib/data/viewer";
import { todayIn } from "@/lib/domain/dates";
import { blockerAgeDays, daysInStage, flagsFor } from "@/lib/domain/flags";
import { STAGES, stageName } from "@/lib/domain/stages";
import {
  addItemComment,
  raiseBlocker,
  resolveBlocker,
  setItemRemaining,
  setItemStage,
  updateItem,
} from "@/app/(app)/items/actions";
import { ItemSheet } from "./item-sheet";

// Item panel (FR-HIST-01/02/04, FR-BLK-01/02): opened with `?item=<id>` on any page.
// Render <ItemPanelFromParams searchParams={…} /> once per page.

const BLOCKER_CATEGORIES = ["dependency", "environment", "access", "requirement", "client", "technical", "other"] as const;

export async function ItemPanelFromParams({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const raw = Array.isArray(params.item) ? params.item[0] : params.item;
  const parsed = z.uuid().safeParse(raw);
  if (!parsed.success) return null;
  return (
    <Suspense fallback={null}>
      <SafeItemPanel itemId={parsed.data} />
    </Suspense>
  );
}

/** A failed panel load shows a message in the sheet instead of breaking the whole page. */
async function SafeItemPanel({ itemId }: { itemId: string }) {
  let panel: Awaited<ReturnType<typeof ItemPanel>> | null = null;
  let failed = false;
  try {
    panel = await ItemPanel({ itemId });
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

async function ItemPanel({ itemId }: { itemId: string }) {
  const viewer = await getViewer();
  const item = await getItem(itemId);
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
  const flags = flagsFor(item, { staleDays: item.staleDays }, today, viewer.timezone);
  const days = daysInStage(item.stageSince, today, viewer.timezone);
  const openBlockers = blockers.filter((b) => b.resolvedAt === null);

  return (
    <ItemSheet title={`${item.key} ${item.title}`} description={`${item.projectName} · ${stageName(item.stage)}`}>
      <div className="flex flex-col gap-7 p-6">
        <div className="flex flex-wrap items-center gap-2">
          <Chip className="font-mono text-xs">{item.key}</Chip>
          <StageBadge stage={item.stage as StageNumber} />
          <FlagBadges flags={flags} />
        </div>

        <DefinitionList
          items={[
            { label: "Assignee", value: item.assigneeName ?? "Unassigned" },
            {
              label: "Stage",
              value: `${stageName(item.stage)} (${days} working day${days === 1 ? "" : "s"})`,
            },
            { label: "Due", value: formatDue(item.dueDate) },
            {
              label: "Estimate / left",
              value: <span className="num">{item.estimateH ?? "–"} h / {item.remainingH ?? "–"} h</span>,
            },
            { label: "Type", value: <span className="capitalize">{item.type}</span> },
            ...(item.externalRef ? [{ label: "External ref", value: item.externalRef }] : []),
          ]}
        />

        {editable && !manageable ? <QuickControls item={item} /> : null}
        {manageable ? <FullEditForm item={item} members={members} /> : null}

        <BlockersBlock item={item} blockers={blockers} open={openBlockers} today={today} timeZone={viewer.timezone} />

        <section className="flex flex-col gap-3">
          <SectionLabel>History</SectionLabel>
          {editable ? (
            <ActionForm action={addItemComment} label={`Comment on ${item.key}`} className="flex flex-col gap-2">
              <input type="hidden" name="itemId" value={item.id} />
              <Textarea name="comment" required maxLength={2000} aria-label="Comment" placeholder="Add a comment" rows={2} />
              <Button type="submit" variant="outline" size="sm" className="self-start">
                Add comment
              </Button>
            </ActionForm>
          ) : null}
          <Timeline events={events} timeZone={viewer.timezone} />
        </section>
      </div>
    </ItemSheet>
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
        <ActionForm action={setItemStage} label={`Stage of ${item.key}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <input type="hidden" name="itemId" value={item.id} />
          <Field label="Stage">
            <NativeSelect name="stage" defaultValue={String(item.stage)}>
              {STAGES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Button type="submit" size="default">
            Set stage
          </Button>
        </ActionForm>
        <ActionForm action={setItemRemaining} label={`Hours left on ${item.key}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <input type="hidden" name="itemId" value={item.id} />
          <Field label="Hours left">
            <Input name="remainingH" type="number" min="0" step="0.25" defaultValue={item.remainingH ?? ""} />
          </Field>
          <Button type="submit" variant="outline">
            Save hours
          </Button>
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
        <Field label="Stage">
          <NativeSelect name="stage" defaultValue={String(item.stage)}>
            {STAGES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </NativeSelect>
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
        <Button type="submit" className="col-span-2 mt-1">
          Save item
        </Button>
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
                <Input name="note" maxLength={1000} placeholder="Resolution note (optional)" aria-label="Resolution note" className="min-w-0 flex-1" />
                <Button type="submit" variant="outline" size="sm">
                  Resolve
                </Button>
              </ActionForm>
            </li>
          );
        })}
      </ul>
      {item.stage < 8 ? (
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
          <Button type="submit" variant="destructive" size="default">
            Raise blocker
          </Button>
        </ActionForm>
      ) : null}
      {resolved.length > 0 ? (
        <p className="text-xs text-ink-3">{resolved.length} resolved blocker(s) are listed in the history.</p>
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Timeline (newest first): who, when, before → after
// ---------------------------------------------------------------------------
function value(v: unknown): string {
  if (v === null || v === undefined || v === "") return "–";
  return String(v);
}

type EventView = {
  tone: Tone;
  title: string;
  /** Before → after values, rendered as Chips. */
  from?: string;
  to?: string;
  /** Free text (comments, blocker descriptions, notes). */
  note?: string;
};

/** How one history row reads: a tone for its dot, a short title, and before/after values when they exist. */
export function eventView(e: ItemEvent): EventView {
  const b = e.before ?? {};
  const a = e.after ?? {};
  switch (e.eventType) {
    case "created":
      return { tone: "info", title: `Created in ${stageName(Number(a.stage ?? 1))}` };
    case "stage_changed":
      return { tone: "info", title: "Stage changed", from: stageName(Number(b.stage)), to: stageName(Number(a.stage)) };
    case "closed":
      return { tone: "good", title: "Closed", from: stageName(Number(b.stage)), to: "Done" };
    case "reopened":
      return { tone: "warning", title: "Reopened", from: "Done", to: stageName(Number(a.stage)) };
    case "assignee_changed":
      return { tone: "neutral", title: "Reassigned" };
    case "estimate_changed":
      return { tone: "muted", title: "Estimate changed", from: `${value(b.estimate_h)} h`, to: `${value(a.estimate_h)} h` };
    case "remaining_changed":
      return { tone: "muted", title: "Hours left changed", from: `${value(b.remaining_h)} h`, to: `${value(a.remaining_h)} h` };
    case "due_changed":
      return { tone: "muted", title: "Due date changed", from: value(b.due_date), to: value(a.due_date) };
    case "title_changed":
      return { tone: "muted", title: "Title changed", from: value(b.title), to: value(a.title) };
    case "blocker_raised":
      return { tone: "critical", title: "Blocker raised", note: value(a.description) };
    case "blocker_resolved":
      return {
        tone: "good",
        title: "Blocker resolved",
        note: `${value(b.description)}${a.note ? ` (${value(a.note)})` : ""}`,
      };
    case "picked_today":
      return { tone: "info", title: `Picked for today (${value(a.date)})` };
    case "comment":
      return { tone: "muted", title: "Comment", note: e.comment ?? "" };
    case "synced":
      return { tone: "muted", title: "Synced" };
    default:
      return { tone: "muted", title: e.eventType };
  }
}

function Timeline({ events, timeZone }: { events: ItemEvent[]; timeZone: string }) {
  if (events.length === 0) return <EmptyState title="No history yet." className="py-6" />;
  return (
    <ol
      aria-label="History, newest first"
      className="relative flex flex-col gap-5 pl-7 before:absolute before:top-2 before:bottom-2 before:left-[7px] before:w-px before:bg-border"
    >
      {events.map((e) => {
        const view = eventView(e);
        return (
          <li key={e.id} className="relative flex min-w-0 flex-col gap-1.5">
            <span aria-hidden="true" className="absolute top-[3px] -left-7 grid size-4 place-items-center rounded-full bg-card">
              <Dot tone={view.tone} />
            </span>
            <span className="text-xs text-ink-3">
              <span className="num">{format(new TZDate(e.at, timeZone), "d MMM yyyy, HH:mm")}</span> · {e.actorName ?? "System"}
            </span>
            <span className={e.eventType === "comment" ? "text-[13px] text-ink italic" : "text-[13px] font-medium text-ink"}>
              {view.title}
            </span>
            {view.from !== undefined || view.to !== undefined ? (
              <span className="flex flex-wrap items-center gap-1.5 text-xs">
                <Chip className="max-w-[16rem] text-ink-2">{view.from ?? "–"}</Chip>
                <span aria-hidden="true" className="text-ink-3">→</span>
                <Chip className="max-w-[16rem] text-ink">{view.to ?? "–"}</Chip>
              </span>
            ) : null}
            {view.note ? <p className="text-[13px] leading-relaxed whitespace-pre-wrap text-ink-2">{view.note}</p> : null}
          </li>
        );
      })}
    </ol>
  );
}
