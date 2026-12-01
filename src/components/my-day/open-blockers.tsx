import Link from "next/link";
import { EmptyState } from "@/components/dash/empty-state";
import { Tag } from "@/components/dash/pill";
import type { Blocker } from "@/lib/data/items";
import type { IsoDate } from "@/lib/domain/dates";
import { blockerAgeDays } from "@/lib/domain/flags";

// Open blockers with age in working days (FR-BLK-02). Critical tint from 1 working day.

export function OpenBlockers({
  blockers,
  today,
  timeZone,
  holidays = new Set(),
}: {
  blockers: Blocker[];
  today: IsoDate;
  timeZone: string;
  /** Company holidays (FR-TEAM-04) are not working days for the age. */
  holidays?: ReadonlySet<IsoDate>;
}) {
  if (blockers.length === 0) {
    return <EmptyState title="No open blockers." />;
  }
  return (
    <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-[10px] border border-border">
      {blockers.map((b) => {
        const age = blockerAgeDays(b.raisedAt, today, timeZone, holidays);
        const old = age >= 1;
        return (
          <li key={b.id} className="flex flex-col gap-1.5 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link
                href={`?item=${b.workItemId}`}
                scroll={false}
                className="min-w-0 text-[13px] font-medium text-ink underline-offset-4 hover:underline"
              >
                <span className="font-mono text-xs text-ink-3">{b.itemKey}</span> {b.itemTitle}
              </Link>
              <Tag tone={old ? "critical" : "muted"}>
                {age} working day{age === 1 ? "" : "s"} old{old ? " · 1+ working day" : ""}
              </Tag>
            </div>
            <p className="text-[13px] text-ink-2">{b.description}</p>
            {b.ownerName ? <p className="text-xs text-ink-3">Owner {b.ownerName}</p> : null}
          </li>
        );
      })}
    </ul>
  );
}
