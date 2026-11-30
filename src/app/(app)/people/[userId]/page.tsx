import { forbidden, notFound } from "next/navigation";
import { z } from "zod";
import { AvailabilityBar } from "@/components/availability-bar";
import { BucketList } from "@/components/bucket/bucket-list";
import { ItemPanelFromParams } from "@/components/item-panel/item-panel";
import { STATUS_LABEL } from "@/components/my-day/update-form";
import { Separator } from "@/components/ui/separator";
import { getAvailability } from "@/lib/data/availability";
import { listDailyUpdates, listOpenItemsFor } from "@/lib/data/items";
import { DataError } from "@/lib/data/projects";
import { canEditItem, getViewer } from "@/lib/data/viewer";
import { todayIn } from "@/lib/domain/dates";
import { createClient } from "@/lib/supabase/server";

// Teammate bucket (FR-BKT-05): read-only for teammates; leads and PMs get controls.
// Only items in projects the viewer is a member of are listed; other load is in the masked totals.

type Props = {
  params: Promise<{ userId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function PersonPage({ params, searchParams }: Props) {
  const { userId } = await params;
  const parsed = z.uuid().safeParse(userId);
  if (!parsed.success) {
    notFound();
  }

  try {
    return await Person({ userId: parsed.data, searchParams });
  } catch (error) {
    if (error instanceof DataError) {
      return <p className="text-lg text-destructive">{error.message} Please refresh.</p>;
    }
    throw error;
  }
}

async function Person({ userId, searchParams }: { userId: string; searchParams: Props["searchParams"] }) {
  const viewer = await getViewer();
  const supabase = await createClient();
  // RLS returns the profile only to people allowed to see this person.
  const { data: person, error } = await supabase.from("profiles").select("id, name").eq("id", userId).maybeSingle();
  if (error) {
    console.error("[people] profile query failed", { code: error.code });
    throw new DataError("Could not load this person.");
  }
  if (!person) {
    forbidden();
  }

  const today = todayIn(viewer.timezone);
  const [items, updates, availability] = await Promise.all([
    listOpenItemsFor(userId),
    listDailyUpdates([userId], today),
    getAvailability([userId], today),
  ]);
  const theirs = availability.get(userId);
  const update = updates[0] ?? null;
  const canEditAny = items.some((item) => canEditItem(viewer, item));
  const titleById = new Map(items.map((i) => [i.id, `${i.key} ${i.title}`]));

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-2">
        <h1 className="text-5xl font-semibold tracking-tight">{person.name}</h1>
        {!canEditAny ? (
          <p className="text-lg text-muted-foreground">Read-only view. Only the assignee, their lead or a project admin can change these items.</p>
        ) : null}
      </div>

      {theirs ? (
        <section aria-labelledby="availability-heading" className="flex flex-col gap-4">
          <h2 id="availability-heading" className="text-3xl font-semibold tracking-tight">
            Availability
          </h2>
          <AvailabilityBar title="Today" availability={theirs.day} />
          <AvailabilityBar title="This week" availability={theirs.week} showProjects />
        </section>
      ) : null}

      <Separator />

      <section aria-labelledby="update-heading" className="flex flex-col gap-3">
        <h2 id="update-heading" className="text-3xl font-semibold tracking-tight">
          Today&apos;s update
        </h2>
        {update ? (
          <dl className="grid gap-x-6 gap-y-2 text-lg sm:grid-cols-[max-content_1fr]">
            <dt className="text-muted-foreground">Status</dt>
            <dd>{STATUS_LABEL[update.status]}</dd>
            <dt className="text-muted-foreground">Yesterday</dt>
            <dd className="whitespace-pre-wrap">{update.yesterday || "–"}</dd>
            <dt className="text-muted-foreground">Today</dt>
            <dd>
              {update.todayItemIds.length
                ? update.todayItemIds.map((id) => titleById.get(id) ?? "An item in another project").join("; ")
                : "–"}
            </dd>
            <dt className="text-muted-foreground">Blockers</dt>
            <dd className="whitespace-pre-wrap">{update.blockersText || "–"}</dd>
          </dl>
        ) : (
          <p className="text-lg text-muted-foreground">No update posted today.</p>
        )}
      </section>

      <Separator />

      <section aria-labelledby="bucket-heading" className="flex flex-col gap-4">
        <h2 id="bucket-heading" className="text-3xl font-semibold tracking-tight">
          Bucket
        </h2>
        <BucketList
          items={items}
          today={today}
          timeZone={viewer.timezone}
          canEdit={(item) => canEditItem(viewer, item)}
          itemHref={(item) => `?item=${item.id}`}
          emptyText="No open items you can see."
        />
      </section>

      <ItemPanelFromParams searchParams={searchParams} />
    </div>
  );
}
