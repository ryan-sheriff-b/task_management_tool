import Link from "next/link";
import { format, parseISO } from "date-fns";
import { ActionForm } from "@/components/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { WorkItem } from "@/lib/data/items";
import type { IsoDate } from "@/lib/domain/dates";
import { daysInStage, FLAG_LABEL, flagsFor, type ItemFlag } from "@/lib/domain/flags";
import { nextStage, previousStage, STAGES, stageName } from "@/lib/domain/stages";
import { setItemRemaining, setItemStage } from "@/app/(app)/items/actions";

// A person's bucket grouped by stage (FR-BKT-01..05) with one-click stage and hours controls
// (FR-ITEM-02). Pass `canEdit` per item; read-only viewers see no controls (RLS refuses anyway).

const FLAG_VARIANT: Record<ItemFlag, "destructive" | "secondary" | "outline"> = {
  blocked: "destructive",
  overdue: "destructive",
  stale: "secondary",
  no_estimate: "outline",
};

export function FlagBadges({ flags }: { flags: ItemFlag[] }) {
  if (flags.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {flags.map((flag) => (
        <Badge key={flag} variant={FLAG_VARIANT[flag]} className="text-sm">
          {FLAG_LABEL[flag]}
        </Badge>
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
    return <p className="text-lg text-muted-foreground">{emptyText}</p>;
  }

  const groups = STAGES.map((stage) => ({ stage, items: items.filter((i) => i.stage === stage.id) })).filter(
    (g) => g.items.length > 0,
  );

  return (
    <div className="flex flex-col gap-6">
      {groups.map(({ stage, items: stageItems }) => (
        <section key={stage.id} aria-label={`${stage.name}, ${stageItems.length} items`} className="flex flex-col gap-2">
          <h3 className="text-xl font-semibold">
            {stage.name} <span className="text-muted-foreground">({stageItems.length})</span>
          </h3>
          <ul className="flex flex-col divide-y rounded-lg border">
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

  return (
    <li className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <Link href={href} scroll={false} className="text-lg font-medium underline-offset-4 hover:underline">
          <span className="font-mono text-muted-foreground">{item.key}</span> {item.title}
        </Link>
        <p className="text-base text-muted-foreground">
          {item.projectName}
          {showAssignee ? ` · ${item.assigneeName ?? "Unassigned"}` : ""} · {days} working day{days === 1 ? "" : "s"} in
          stage · Due {formatDue(item.dueDate)} ·{" "}
          {item.remainingH !== null
            ? `${item.remainingH} h left`
            : item.estimateH !== null
              ? `${item.estimateH} h estimate`
              : "No estimate"}
        </p>
        <FlagBadges flags={flags} />
      </div>

      {editable ? (
        <div className="flex flex-wrap items-start gap-2">
          {prev ? (
            <ActionForm action={setItemStage} label={`Move ${item.key} back to ${stageName(prev)}`} className="flex flex-col">
              <input type="hidden" name="itemId" value={item.id} />
              <input type="hidden" name="stage" value={prev} />
              <Button type="submit" variant="outline" className="h-10 text-base">
                ← {stageName(prev)}
              </Button>
            </ActionForm>
          ) : null}
          {next ? (
            <ActionForm action={setItemStage} label={`Move ${item.key} to ${stageName(next)}`} className="flex flex-col">
              <input type="hidden" name="itemId" value={item.id} />
              <input type="hidden" name="stage" value={next} />
              <Button type="submit" className="h-10 text-base">
                {stageName(next)} →
              </Button>
            </ActionForm>
          ) : null}
          <ActionForm action={setItemRemaining} label={`Hours left on ${item.key}`} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="itemId" value={item.id} />
            <Input
              name="remainingH"
              type="number"
              min="0"
              step="0.25"
              defaultValue={item.remainingH ?? ""}
              aria-label={`Hours left on ${item.key}`}
              placeholder="h left"
              className="h-10 w-24 text-base"
            />
            <Button type="submit" variant="outline" className="h-10 text-base">
              Save h
            </Button>
          </ActionForm>
        </div>
      ) : null}
    </li>
  );
}
