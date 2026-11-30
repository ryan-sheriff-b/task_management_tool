import { AvailabilityBar } from "@/components/availability-bar";
import { BucketList } from "@/components/bucket/bucket-list";
import { ItemPanelFromParams } from "@/components/item-panel/item-panel";
import { NonProjectTime } from "@/components/my-day/non-project-time";
import { OpenBlockers } from "@/components/my-day/open-blockers";
import { UpdateForm } from "@/components/my-day/update-form";
import { Separator } from "@/components/ui/separator";
import { getAvailability } from "@/lib/data/availability";
import {
  getPreviousUpdate,
  listDailyUpdates,
  listNonProjectTime,
  listOpenBlockersForItems,
  listOpenItemsFor,
} from "@/lib/data/items";
import { DataError } from "@/lib/data/projects";
import { canEditItem, getViewer } from "@/lib/data/viewer";
import { todayIn } from "@/lib/domain/dates";
import { workWeekOf } from "@/lib/domain/working-days";

// S1 My Day (FR-UPD-01/03, FR-ITEM-02, FR-BKT-01..04, FR-AVL-01/02, FR-BLK-01).

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function MyDayPage({ searchParams }: { searchParams: SearchParams }) {
  try {
    return await MyDay({ searchParams });
  } catch (error) {
    if (error instanceof DataError) {
      return <p className="text-lg text-destructive">{error.message} Please refresh.</p>;
    }
    throw error;
  }
}

async function MyDay({ searchParams }: { searchParams: SearchParams }) {
  const viewer = await getViewer();
  const today = todayIn(viewer.timezone);
  const week = workWeekOf(today);
  const firstName = viewer.name.split(" ")[0] || viewer.name;

  const [items, updates, previous, availability, nonProject] = await Promise.all([
    listOpenItemsFor(viewer.userId),
    listDailyUpdates([viewer.userId], today),
    getPreviousUpdate(viewer.userId, today),
    getAvailability([viewer.userId], today),
    listNonProjectTime(viewer.userId, week.from),
  ]);
  const blockers = await listOpenBlockersForItems(items.map((i) => i.id));
  const todayUpdate = updates[0] ?? null;
  const titleById = new Map(items.map((i) => [i.id, `${i.key} ${i.title}`]));
  const previousPickTitles = (previous?.todayItemIds ?? [])
    .map((id) => titleById.get(id))
    .filter((t): t is string => Boolean(t));
  const mine = availability.get(viewer.userId);

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-2">
        <h1 className="text-5xl font-semibold tracking-tight">My Day</h1>
        <p className="text-2xl">Good to see you, {firstName}.</p>
        <p className="text-lg text-muted-foreground">
          {todayUpdate ? "Your update for today is posted. You can change it until the end of the day." : "You have not posted today's update yet."}
        </p>
      </div>

      {mine ? (
        <section aria-labelledby="availability-heading" className="flex flex-col gap-4">
          <h2 id="availability-heading" className="text-3xl font-semibold tracking-tight">
            Availability
          </h2>
          <AvailabilityBar title="Today" availability={mine.day} />
          <AvailabilityBar title="This week" availability={mine.week} showProjects />
        </section>
      ) : null}

      <Separator />

      <section aria-labelledby="update-heading" className="flex flex-col gap-4">
        <h2 id="update-heading" className="text-3xl font-semibold tracking-tight">
          Today&apos;s update
        </h2>
        <UpdateForm items={items} todayUpdate={todayUpdate} previousPickTitles={previousPickTitles} />
      </section>

      <Separator />

      <section aria-labelledby="blockers-heading" className="flex flex-col gap-4">
        <h2 id="blockers-heading" className="text-3xl font-semibold tracking-tight">
          My open blockers
        </h2>
        <OpenBlockers blockers={blockers} today={today} timeZone={viewer.timezone} />
      </section>

      <Separator />

      <section aria-labelledby="bucket-heading" className="flex flex-col gap-4">
        <h2 id="bucket-heading" className="text-3xl font-semibold tracking-tight">
          My bucket
        </h2>
        <BucketList
          items={items}
          today={today}
          timeZone={viewer.timezone}
          canEdit={(item) => canEditItem(viewer, item)}
          itemHref={(item) => `?item=${item.id}`}
          emptyText="No open items are assigned to you."
        />
      </section>

      <Separator />

      <section aria-labelledby="np-heading" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="np-heading" className="text-3xl font-semibold tracking-tight">
            Non-project time
          </h2>
          <p className="text-lg text-muted-foreground">Training, pre-sales, meetings and interviews reduce your project capacity.</p>
        </div>
        <NonProjectTime entries={nonProject} />
      </section>

      <ItemPanelFromParams searchParams={searchParams} />
    </div>
  );
}
