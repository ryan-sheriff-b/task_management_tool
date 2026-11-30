import { Suspense } from "react";
import { format } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { z } from "zod";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { FlagBadges, formatDue } from "@/components/bucket/bucket-list";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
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

const inputClass = "h-10 text-base";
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
        <p className="text-lg text-destructive">Something went wrong while loading the item.</p>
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
        <p className="text-lg text-muted-foreground">Close this panel to continue.</p>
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
      <div className="flex flex-col gap-6 text-base">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-base">
          <dt className="text-muted-foreground">Assignee</dt>
          <dd>{item.assigneeName ?? "Unassigned"}</dd>
          <dt className="text-muted-foreground">Stage</dt>
          <dd>
            {stageName(item.stage)} ({days} working day{days === 1 ? "" : "s"})
          </dd>
          <dt className="text-muted-foreground">Due</dt>
          <dd>{formatDue(item.dueDate)}</dd>
          <dt className="text-muted-foreground">Estimate / left</dt>
          <dd>
            {item.estimateH ?? "–"} h / {item.remainingH ?? "–"} h
          </dd>
          <dt className="text-muted-foreground">Type</dt>
          <dd className="capitalize">{item.type}</dd>
          {item.externalRef ? (
            <>
              <dt className="text-muted-foreground">External ref</dt>
              <dd>{item.externalRef}</dd>
            </>
          ) : null}
        </dl>
        <FlagBadges flags={flags} />

        {editable && !manageable ? <QuickControls item={item} /> : null}
        {manageable ? <FullEditForm item={item} members={members} /> : null}

        <Separator />
        <BlockersBlock item={item} blockers={blockers} open={openBlockers} today={today} timeZone={viewer.timezone} />

        <Separator />
        <section className="flex flex-col gap-3">
          <h3 className="text-xl font-semibold">History</h3>
          {editable ? (
            <ActionForm action={addItemComment} label={`Comment on ${item.key}`} className="flex flex-col gap-2">
              <input type="hidden" name="itemId" value={item.id} />
              <Textarea name="comment" required maxLength={2000} aria-label="Comment" placeholder="Add a comment" className="text-base" />
              <Button type="submit" variant="outline" className="h-10 self-start text-base">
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

function QuickControls({ item }: { item: WorkItem }) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <ActionForm action={setItemStage} label={`Stage of ${item.key}`} className="flex flex-wrap items-end gap-2">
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
        <Button type="submit" className="h-10 text-base">
          Set stage
        </Button>
      </ActionForm>
      <ActionForm action={setItemRemaining} label={`Hours left on ${item.key}`} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="itemId" value={item.id} />
        <Field label="Hours left">
          <Input name="remainingH" type="number" min="0" step="0.25" defaultValue={item.remainingH ?? ""} className={`${inputClass} w-28`} />
        </Field>
        <Button type="submit" variant="outline" className="h-10 text-base">
          Save hours
        </Button>
      </ActionForm>
    </div>
  );
}

function FullEditForm({ item, members }: { item: WorkItem; members: { userId: string; name: string }[] }) {
  return (
    <ActionForm action={updateItem} label={`Edit ${item.key}`} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="itemId" value={item.id} />
      <Field label="Title" className="basis-full">
        <Input name="title" defaultValue={item.title} required maxLength={300} className={inputClass} />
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
        <Input name="estimateH" type="number" min="0" step="0.25" defaultValue={item.estimateH ?? ""} className={`${inputClass} w-28`} />
      </Field>
      <Field label="Hours left">
        <Input name="remainingH" type="number" min="0" step="0.25" defaultValue={item.remainingH ?? ""} className={`${inputClass} w-28`} />
      </Field>
      <Field label="Due date">
        <Input name="dueDate" type="date" defaultValue={item.dueDate ?? ""} className={inputClass} />
      </Field>
      <Field label="External ref">
        <Input name="externalRef" defaultValue={item.externalRef ?? ""} maxLength={100} className={inputClass} />
      </Field>
      <Button type="submit" className="h-10 text-base">
        Save item
      </Button>
    </ActionForm>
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
      <h3 className="text-xl font-semibold">Blockers</h3>
      {open.length === 0 ? <p className="text-muted-foreground">No open blockers.</p> : null}
      <ul className="flex flex-col gap-3">
        {open.map((b) => {
          const age = blockerAgeDays(b.raisedAt, today, timeZone);
          return (
            <li key={b.id} className="flex flex-col gap-2 rounded-lg border border-destructive/40 p-3">
              <p>
                <span className={age >= 1 ? "font-semibold text-destructive" : "font-semibold"}>
                  {age} working day{age === 1 ? "" : "s"} old
                </span>{" "}
                · <span className="capitalize">{b.category}</span> · raised by {b.raisedByName ?? "unknown"}
                {b.ownerName ? ` · owner ${b.ownerName}` : ""}
              </p>
              <p>{b.description}</p>
              <ActionForm action={resolveBlocker} label={`Resolve blocker on ${item.key}`} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="blockerId" value={b.id} />
                <Input name="note" maxLength={1000} placeholder="Resolution note (optional)" aria-label="Resolution note" className={`${inputClass} flex-1`} />
                <Button type="submit" variant="outline" className="h-10 text-base">
                  Resolve
                </Button>
              </ActionForm>
            </li>
          );
        })}
      </ul>
      {item.stage < 8 ? (
        <ActionForm action={raiseBlocker} label={`Raise a blocker on ${item.key}`} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="itemId" value={item.id} />
          <input type="hidden" name="ownerId" value="" />
          <Field label="New blocker" className="min-w-64 flex-1">
            <Input name="description" required maxLength={1000} className={inputClass} />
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
          <Button type="submit" variant="destructive" className="h-10 text-base">
            Raise blocker
          </Button>
        </ActionForm>
      ) : null}
      {resolved.length > 0 ? (
        <p className="text-sm text-muted-foreground">{resolved.length} resolved blocker(s) are listed in the history.</p>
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

export function describeEvent(e: ItemEvent): string {
  const b = e.before ?? {};
  const a = e.after ?? {};
  switch (e.eventType) {
    case "created":
      return `Created in ${stageName(Number(a.stage ?? 1))}`;
    case "stage_changed":
      return `Stage ${stageName(Number(b.stage))} → ${stageName(Number(a.stage))}`;
    case "closed":
      return `Closed (${stageName(Number(b.stage))} → Done)`;
    case "reopened":
      return `Reopened (Done → ${stageName(Number(a.stage))})`;
    case "assignee_changed":
      return "Reassigned";
    case "estimate_changed":
      return `Estimate ${value(b.estimate_h)} h → ${value(a.estimate_h)} h`;
    case "remaining_changed":
      return `Hours left ${value(b.remaining_h)} h → ${value(a.remaining_h)} h`;
    case "due_changed":
      return `Due date ${value(b.due_date)} → ${value(a.due_date)}`;
    case "title_changed":
      return `Title "${value(b.title)}" → "${value(a.title)}"`;
    case "blocker_raised":
      return `Blocker raised: ${value(a.description)}`;
    case "blocker_resolved":
      return `Blocker resolved: ${value(b.description)}${a.note ? ` (${value(a.note)})` : ""}`;
    case "picked_today":
      return `Picked for today (${value(a.date)})`;
    case "comment":
      return e.comment ?? "";
    case "synced":
      return "Synced";
    default:
      return e.eventType;
  }
}

function Timeline({ events, timeZone }: { events: ItemEvent[]; timeZone: string }) {
  if (events.length === 0) return <p className="text-muted-foreground">No history yet.</p>;
  return (
    <ol className="flex flex-col gap-3" aria-label="History, newest first">
      {events.map((e) => (
        <li key={e.id} className="flex flex-col border-l-2 pl-3">
          <span className="text-sm text-muted-foreground">
            {format(new TZDate(e.at, timeZone), "d MMM yyyy, HH:mm")} · {e.actorName ?? "System"}
          </span>
          <span className={e.eventType === "comment" ? "italic" : undefined}>{describeEvent(e)}</span>
        </li>
      ))}
    </ol>
  );
}
