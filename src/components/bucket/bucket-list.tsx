import Link from "next/link";
import { format, parseISO } from "date-fns";
import { ActionForm } from "@/components/action-form";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Chip, Tag, type Tone } from "@/components/dash/pill";
import { EmptyState } from "@/components/dash/empty-state";
import { StageBadge } from "@/components/dash/stage-badge";
import type { WorkItem } from "@/lib/data/items";
import type { IsoDate } from "@/lib/domain/dates";
import { daysInStage, FLAG_LABEL, flagsFor, type ItemFlag } from "@/lib/domain/flags";
import { nextStage, previousStage, STAGES, stageName } from "@/lib/domain/stages";
import { setItemRemaining, setItemStage } from "@/app/(app)/items/actions";
import { SubmitButton } from "@/components/submit-button";

// A person's bucket grouped by stage (FR-BKT-01..05) with one-click stage and hours controls
// (FR-ITEM-02). Pass `canEdit` per item; read-only viewers see no controls (RLS refuses anyway).

const FLAG_TONE: Record<ItemFlag, Tone> = {
  blocked: "critical",
  overdue: "critical",
  stale: "warning",
  no_estimate: "muted",
};

export function FlagBadges({ flags }: { flags: ItemFlag[] }) {
  if (flags.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1.5">
      {flags.map((flag) => (
        <Tag key={flag} tone={FLAG_TONE[flag]}>
          {FLAG_LABEL[flag]}
        </Tag>
      ))}
    </span>
  );
}

export function formatDue(date: string | null): string {
  return date ? format(parseISO(date), "EEE d MMM") : "No due date";
}

export function BucketList({
  items,
  today,
  timeZone,
  canEdit,
  itemHref,
  showAssignee = false,
  emptyText = "Nothing here yet.",
}: {
  items: WorkItem[];
  today: IsoDate;
  timeZone: string;
  canEdit: (item: WorkItem) => boolean;
  /** Link that opens the item panel, e.g. `?item=<id>` on the current page. */
  itemHref: (item: WorkItem) => string;
  showAssignee?: boolean;
  emptyText?: string;
}) {
  if (items.length === 0) {
    return <EmptyState title={emptyText} />;
  }

  const groups = STAGES.map((stage) => ({ stage, items: items.filter((i) => i.stage === stage.id) })).filter(
    (g) => g.items.length > 0,
  );

  return (
    <div className="flex flex-col gap-5">
      {groups.map(({ stage, items: stageItems }) => (
        <section key={stage.id} aria-label={`${stage.name}, ${stageItems.length} items`} className="flex flex-col gap-2">
          <header className="flex flex-wrap items-center gap-2">
            <StageBadge stage={stage.id} />
            <span className="num text-xs text-ink-3">· {stageItems.length}</span>
            {!stage.countsInLoad && stage.id === 1 ? (
              <span className="text-xs text-ink-3">(not counted in load)</span>
            ) : null}
          </header>
          <ul
            className={cn(
              "flex flex-col divide-y divide-border overflow-hidden rounded-[10px] border border-border",
              !stage.countsInLoad && stage.id === 1 && "border-dashed",
            )}
          >
            {stageItems.map((item) => (
              <BucketRow
                key={item.id}
                item={item}
                today={today}
                timeZone={timeZone}
                editable={canEdit(item)}
                href={itemHref(item)}
                showAssignee={showAssignee}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function BucketRow({
  item,
  today,
  timeZone,
  editable,
  href,
  showAssignee,
}: {
  item: WorkItem;
  today: IsoDate;
  timeZone: string;
  editable: boolean;
  href: string;
  showAssignee: boolean;
}) {
  const flags = flagsFor(item, { staleDays: item.staleDays }, today, timeZone);
  const days = daysInStage(item.stageSince, today, timeZone);
  const prev = previousStage(item.stage);
  const next = nextStage(item.stage);
  const hours =
    item.remainingH !== null
      ? `${item.remainingH} h left`
      : item.estimateH !== null
        ? `${item.estimateH} h estimate`
        : "No estimate";

  return (
    <li className="flex flex-col gap-3 bg-card p-3.5 transition-colors hover:bg-row-hover lg:flex-row lg:items-start lg:justify-between">
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Chip className="font-mono text-[11px] tracking-[0.02em]">{item.key}</Chip>
          <Link
            href={href}
            scroll={false}
            className="min-w-0 text-sm leading-snug font-medium text-ink underline-offset-4 hover:underline"
          >
            {item.title}
          </Link>
          <FlagBadges flags={flags} />
        </div>
        <p className="text-xs leading-relaxed text-ink-3">
          {item.projectName}
          {showAssignee ? ` · ${item.assigneeName ?? "Unassigned"}` : ""} · {days} working day{days === 1 ? "" : "s"} in
          stage · Due {formatDue(item.dueDate)} · <span className="num">{hours}</span>
        </p>
      </div>

      {editable ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {prev ? (
            <ActionForm action={setItemStage} label={`Move ${item.key} back to ${stageName(prev)}`}>
              <input type="hidden" name="itemId" value={item.id} />
              <input type="hidden" name="stage" value={prev} />
              <SubmitButton variant="outline" size="sm">
                ← {stageName(prev)}
              </SubmitButton>
            </ActionForm>
          ) : null}
          {next ? (
            <ActionForm action={setItemStage} label={`Move ${item.key} to ${stageName(next)}`}>
              <input type="hidden" name="itemId" value={item.id} />
              <input type="hidden" name="stage" value={next} />
              <SubmitButton variant="outline" size="sm">
                {stageName(next)} →
              </SubmitButton>
            </ActionForm>
          ) : null}
          <ActionForm
            action={setItemRemaining}
            label={`Hours left on ${item.key}`}
            className="flex flex-wrap items-center gap-1.5"
          >
            <input type="hidden" name="itemId" value={item.id} />
            <Input
              name="remainingH"
              type="number"
              min="0"
              step="0.25"
              defaultValue={item.remainingH ?? ""}
              aria-label={`Hours left on ${item.key}`}
              placeholder="h left"
              className="h-7 w-20 px-2 text-xs"
            />
            <SubmitButton variant="outline" size="sm">
              Save h
            </SubmitButton>
          </ActionForm>
        </div>
      ) : null}
    </li>
  );
}
