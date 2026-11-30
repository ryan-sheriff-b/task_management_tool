import Link from "next/link";
import type { Blocker } from "@/lib/data/items";
import type { IsoDate } from "@/lib/domain/dates";
import { blockerAgeDays } from "@/lib/domain/flags";

// Open blockers with age in working days (FR-BLK-02). Red, with a text label, from 1 day.

export function OpenBlockers({ blockers, today, timeZone }: { blockers: Blocker[]; today: IsoDate; timeZone: string }) {
  if (blockers.length === 0) {
    return <p className="text-lg text-muted-foreground">No open blockers.</p>;
  }
  return (
    <ul className="flex flex-col gap-3">
      {blockers.map((b) => {
        const age = blockerAgeDays(b.raisedAt, today, timeZone);
        const old = age >= 1;
        return (
          <li key={b.id} className="flex flex-col gap-1 rounded-lg border p-3 text-lg">
            <Link href={`?item=${b.workItemId}`} scroll={false} className="font-medium underline-offset-4 hover:underline">
              <span className="font-mono text-muted-foreground">{b.itemKey}</span> {b.itemTitle}
            </Link>
            <span>{b.description}</span>
            <span className={old ? "font-semibold text-destructive" : "text-muted-foreground"}>
              {age} working day{age === 1 ? "" : "s"} old{old ? " · 1+ working day" : ""}
              {b.ownerName ? ` · owner ${b.ownerName}` : ""}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
