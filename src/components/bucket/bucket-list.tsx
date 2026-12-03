import Link from "next/link";
import { format, parseISO } from "date-fns";
import { cn } from "@/lib/utils";
import { Tag, type Tone } from "@/components/dash/pill";
import { EmptyState } from "@/components/dash/empty-state";
import type { WorkItem } from "@/lib/data/items";
import type { IsoDate } from "@/lib/domain/dates";
import { daysInStage, FLAG_LABEL, flagsFor, type ItemFlag } from "@/lib/domain/flags";
import { STAGES, isOpen } from "@/lib/domain/stages";
import { StatusBadge } from "@/components/dash/stage-badge";
import { ItemStatusButtons } from "@/components/item-status-buttons";

// A person's bucket grouped by phase (FR-BKT-01..05): phases that count toward load first
// (2 → 7), Backlog last and marked "not counted in load". Each task shows its status (To do /
// In progress); completed tasks leave the bucket. Rows link to the item panel (`?item=<id>`);
// people who may edit the task also get one-click Start / Done / Back to To do (FR-ITEM-02).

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

/** Load phases in order, then Backlog. Completed tasks are not part of a bucket. */
const BUCKET_ORDER = [...STAGES.filter((s) => s.countsInLoad), ...STAGES.filter((s) => s.id === 1)];

export function BucketList({
  items,
  today,
  timeZone,
  holidays = new Set(),
  canEdit,
  itemHref,
  showAssignee = false,
  emptyText = "Nothing here yet.",
}: {
  items: WorkItem[];
  today: IsoDate;
  timeZone: string;
  /** Company holidays (FR-TEAM-04): not working days for stale flags and day counts. */
  holidays?: ReadonlySet<IsoDate>;
  /** Who may change each task's status here (mirrors RLS for UX; RLS enforces it either way). */
  canEdit?: (item: WorkItem) => boolean;
  /** Link that opens the item panel, e.g. `?item=<id>` on the current page. */
  itemHref: (item: WorkItem) => string;
  showAssignee?: boolean;
  emptyText?: string;
}) {
  const openItems = items.filter((i) => isOpen(i.status));
  if (openItems.length === 0) {
    return <EmptyState title={emptyText} />;
  }

  const groups = BUCKET_ORDER.map((stage) => ({ stage, items: openItems.filter((i) => i.stage === stage.id) })).filter(
    (g) => g.items.length > 0,
  );

  return (
    <div className="flex flex-col gap-5">
      {groups.map(({ stage, items: stageItems }) => {
        const backlog = stage.id === 1;
        return (
          <section key={stage.id} aria-label={`${stage.name}, ${stageItems.length} items`} className="flex flex-col gap-2">
            <h3 className="label-caps">
              {stage.id} · {stage.name} · {stageItems.length}
              {backlog ? <span className="normal-case tracking-normal"> (not counted in load)</span> : null}
            </h3>
            <ul className="flex flex-col gap-2">
              {stageItems.map((item) => (
                <BucketRow
                  key={item.id}
                  item={item}
                  today={today}
                  timeZone={timeZone}
                  holidays={holidays}
                  href={itemHref(item)}
                  showAssignee={showAssignee}
                  dashed={backlog}
                  editable={canEdit ? canEdit(item) : false}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function BucketRow({
  item,
  today,
  timeZone,
  holidays,
  href,
  showAssignee,
  dashed,
  editable,
}: {
  item: WorkItem;
  today: IsoDate;
  timeZone: string;
  holidays: ReadonlySet<IsoDate>;
  href: string;
  showAssignee: boolean;
  dashed: boolean;
  editable: boolean;
}) {
  const flags = flagsFor(item, { staleDays: item.staleDays }, today, timeZone, holidays);
  const days = daysInStage(item.stageSince, today, timeZone, holidays);
  const meta = dashed
    ? [item.estimateH !== null ? `est. ${item.estimateH} h` : "no estimate"]
    : [
        `${days} d in phase`,
        item.estimateH !== null ? `${item.estimateH} h` : "no estimate",
        item.dueDate ? `due ${format(parseISO(item.dueDate), "d MMM")}` : null,
      ].filter(Boolean);

  return (
    <li
      className={cn(
        "flex flex-col gap-2 rounded-[10px] border border-border bg-card px-4 py-3 transition-colors hover:border-border-hover hover:bg-row-hover sm:flex-row sm:items-center sm:justify-between sm:gap-4",
        dashed && "border-dashed",
      )}
    >
      <Link
        href={href}
        scroll={false}
        className="flex min-w-0 flex-1 flex-col gap-1.5 rounded-md focus-visible:ring-3 focus-visible:ring-focus/40 focus-visible:outline-none sm:flex-row sm:items-center sm:justify-between sm:gap-4"
      >
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className={cn("font-mono text-[13px] font-semibold", dashed ? "text-ink" : "text-focus")}>{item.key}</span>
          <span className="min-w-0 break-words text-sm leading-snug text-ink">{item.title}</span>
          <StatusBadge status={item.status} />
          <FlagBadges flags={flags} />
        </span>
        <span className="num shrink-0 text-xs text-ink-3">
          {showAssignee ? `${item.assigneeName ?? "Unassigned"} · ` : ""}
          {meta.join(" · ")}
        </span>
      </Link>
      {editable ? <ItemStatusButtons itemId={item.id} itemKey={item.key} status={item.status} className="shrink-0" /> : null}
    </li>
  );
}
