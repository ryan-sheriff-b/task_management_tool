import { forbidden, notFound } from "next/navigation";
import { format, parseISO } from "date-fns";
import { z } from "zod";
import { BucketList } from "@/components/bucket/bucket-list";
import { ItemPanelFromParams } from "@/components/item-panel/item-panel";
import { STATUS_LABEL, STATUS_TONE } from "@/components/my-day/update-form";
import { AvailabilityDetail } from "@/components/dash/availability-detail";
import { Avatar } from "@/components/dash/avatar";
import { DefinitionList } from "@/components/dash/definition-list";
import { EmptyState } from "@/components/dash/empty-state";
import { PageHeader } from "@/components/dash/page-header";
import { Panel } from "@/components/dash/panel";
import { Pill } from "@/components/dash/pill";
import { getAvailability } from "@/lib/data/availability";
import { listDailyUpdates, listOpenItemsFor } from "@/lib/data/items";
import { DataError } from "@/lib/data/projects";
import { canEditItem, getViewer } from "@/lib/data/viewer";
import { COMPANY_TIME_ZONE, companyToday } from "@/lib/domain/dates";
import { createClient } from "@/lib/supabase/server";
import { getHolidaySet } from "@/lib/data/holidays";

// Teammate bucket (FR-BKT-05): read-only for people who share a project; project admins get controls.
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
      return <p className="text-sm text-ink">{error.message} Please refresh.</p>;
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

  const today = companyToday();
  const [items, updates, availability, holidays] = await Promise.all([
    listOpenItemsFor(userId),
    listDailyUpdates([userId], today),
    getAvailability([userId], today),
    getHolidaySet(),
  ]);
  const theirs = availability.get(userId);
  const update = updates[0] ?? null;
  const canEditAny = items.some((item) => canEditItem(viewer, item));
  const titleById = new Map(items.map((i) => [i.id, `${i.key} ${i.title}`]));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Teammate"
        title={
          <span className="flex flex-wrap items-center gap-3">
            <Avatar name={person.name} size="lg" />
            <span>{person.name}</span>
          </span>
        }
        subtitle={format(parseISO(today), "EEEE d MMMM yyyy")}
        actions={
          canEditAny ? null : (
            <Pill tone="muted">Read-only</Pill>
          )
        }
      />

      {!canEditAny ? (
        <p className="-mt-3 text-[13px] text-ink-3">
          Only the assignee or a project lead can change these items.
        </p>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
        <Panel title="Bucket" subtitle="Open tasks by phase, with their status">
          <BucketList
            items={items}
            today={today}
            timeZone={COMPANY_TIME_ZONE}
            holidays={holidays}
            canEdit={(item) => canEditItem(viewer, item)}
            itemHref={(item) => `?item=${item.id}`}
            emptyText="No open tasks you can see."
          />
        </Panel>

        <div className="flex flex-col gap-6">
          <Panel title="Availability" subtitle="Capacity against remaining hours">
            {theirs ? (
              <div className="flex flex-col gap-5">
                <AvailabilityDetail title="Today" availability={theirs.day} />
                <div className="border-t border-border pt-5">
                  <AvailabilityDetail title="This week" availability={theirs.week} showProjects />
                </div>
              </div>
            ) : (
              <EmptyState title="No availability data yet." />
            )}
          </Panel>

          <Panel title="Today's update" subtitle="As posted by this person">
            {update ? (
              <DefinitionList
                items={[
                  { label: "Status", value: <Pill tone={STATUS_TONE[update.status]}>{STATUS_LABEL[update.status]}</Pill> },
                  { label: "Yesterday", value: update.yesterday || "–" },
                  {
                    label: "Today",
                    value: update.todayItemIds.length
                      ? update.todayItemIds.map((id) => titleById.get(id) ?? "An item in another project").join("; ")
                      : "–",
                  },
                  { label: "Blockers", value: update.blockersText || "–" },
                ]}
              />
            ) : (
              <EmptyState title="No update posted today." />
            )}
          </Panel>
        </div>
      </div>

      <ItemPanelFromParams searchParams={searchParams} />
    </div>
  );
}
