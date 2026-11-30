import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { FlagBadges, formatDue } from "@/components/bucket/bucket-list";
import { Avatar } from "@/components/dash/avatar";
import { DataTable, DataTableBody, DataTableCell, DataTableHead, DataTableHeader, DataTableRow } from "@/components/dash/data-table";
import { EmptyState } from "@/components/dash/empty-state";
import { Meter } from "@/components/dash/meter";
import { Panel } from "@/components/dash/panel";
import { STAGES as STAGE_TONES, StageBadge } from "@/components/dash/stage-badge";
import { Chip } from "@/components/dash/pill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { WorkItem } from "@/lib/data/items";
import type { ProjectDetail, ProjectMember } from "@/lib/data/projects";
import { effectiveRemaining, roundHours } from "@/lib/domain/availability";
import { daysInStage, flagsFor } from "@/lib/domain/flags";
import { STAGES } from "@/lib/domain/stages";
import { createItem } from "@/app/(app)/items/actions";

// Project items (FR-ITEM-01) and stage counts with hours per stage (FR-SDLC-05).
// Items are edited in the item panel (`?item=<id>`), which applies the same RLS rules.

export function StageCounts({ project, items }: { project: ProjectDetail; items: WorkItem[] }) {
  const rows = STAGES.map((stage) => {
    const inStage = items.filter((i) => i.stage === stage.id);
    const hours = inStage.reduce(
      (sum, i) =>
        stage.id === 8
          ? sum
          : sum +
            effectiveRemaining({ remainingH: i.remainingH, estimateH: i.estimateH, defaultEstimateH: project.defaultEstimateH })
              .hours,
      0,
    );
    return { stage, count: inStage.length, hours };
  });
  const totalHours = rows.reduce((sum, r) => sum + r.hours, 0);

  return (
    <Panel title="SDLC stages" subtitle="Items and remaining hours in each stage. Hours share the open total.">
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
        {rows.map(({ stage, count, hours }) => {
          const tone = STAGE_TONES.find((s) => s.n === stage.id)?.tone;
          return (
            <li key={stage.id} className="flex min-w-0 flex-col gap-2.5 rounded-[10px] border border-border bg-control p-3.5">
              <StageBadge stage={stage.id} />
              <span className="num text-2xl leading-none font-semibold tracking-[-0.01em] text-ink">{count}</span>
              {stage.id === 8 ? (
                <span className="text-xs text-ink-3">closed (last 100)</span>
              ) : (
                <>
                  <Meter
                    value={totalHours > 0 ? (hours / totalHours) * 100 : 0}
                    tone={tone}
                    label={`${stage.name}: ${roundHours(hours)} hours left`}
                  />
                  <span className="num text-xs text-ink-3">{roundHours(hours)} h left</span>
                </>
              )}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

export function ItemsSection({
  project,
  items,
  members,
  canCreate,
  today,
  timeZone,
}: {
  project: ProjectDetail;
  items: WorkItem[];
  members: ProjectMember[];
  canCreate: boolean;
  today: string;
  timeZone: string;
}) {
  const open = items.filter((i) => i.stage < 8);
  const closed = items.filter((i) => i.stage === 8);

  return (
    <Panel
      title="Work items"
      subtitle="Open an item to change its stage or hours and to see its history. Items are never deleted; close them by moving them to Done."
      padded={false}
    >
      {canCreate ? (
        <div className="mx-6 mb-5 rounded-[10px] border border-border bg-control p-4">
          <ActionForm action={createItem} label="Add item" className="grid grid-cols-2 items-end gap-3 xl:grid-cols-[minmax(0,1fr)_8rem_minmax(0,10rem)_minmax(0,10rem)_6.5rem_9.5rem_minmax(0,9rem)_auto]">
            <input type="hidden" name="projectId" value={project.id} />
            <Field label="Title" className="col-span-2 xl:col-span-1">
              <Input name="title" required maxLength={300} />
            </Field>
            <Field label="Type">
              <NativeSelect name="type" defaultValue="task">
                <option value="story">Story</option>
                <option value="bug">Bug</option>
                <option value="task">Task</option>
                <option value="support">Support</option>
              </NativeSelect>
            </Field>
            <Field label="Assignee">
              <NativeSelect name="assigneeId" defaultValue="">
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Stage">
              <NativeSelect name="stage" defaultValue="1">
                {STAGES.filter((s) => s.id < 8).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Estimate (h)">
              <Input name="estimateH" type="number" min="0" step="0.25" />
            </Field>
            <Field label="Due date">
              <Input name="dueDate" type="date" />
            </Field>
            <Field label="External ref">
              <Input name="externalRef" maxLength={100} />
            </Field>
            <Button type="submit" className="col-span-2 xl:col-span-1">
              Add item
            </Button>
          </ActionForm>
        </div>
      ) : null}

      {open.length === 0 ? (
        <div className="px-6 pb-6">
          <EmptyState title="No open items." />
        </div>
      ) : (
        <ItemTable items={open} project={project} today={today} timeZone={timeZone} />
      )}

      {closed.length > 0 ? (
        <details className="group border-t border-border">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-6 py-3.5 text-[13px] font-medium text-ink-2 transition-colors hover:bg-row-hover hover:text-ink">
            <span>Recently closed ({closed.length})</span>
            <span aria-hidden="true" className="text-xs text-ink-3 group-open:hidden">Show</span>
            <span aria-hidden="true" className="hidden text-xs text-ink-3 group-open:inline">Hide</span>
          </summary>
          <ItemTable items={closed} project={project} today={today} timeZone={timeZone} />
        </details>
      ) : null}
    </Panel>
  );
}

function ItemTable({
  items,
  project,
  today,
  timeZone,
}: {
  items: WorkItem[];
  project: ProjectDetail;
  today: string;
  timeZone: string;
}) {
  return (
    <DataTable label="Work items">
      <DataTableHeader>
        <DataTableRow>
          <DataTableHead className="pl-6">Item</DataTableHead>
          <DataTableHead>Assignee</DataTableHead>
          <DataTableHead>Stage</DataTableHead>
          <DataTableHead>Due</DataTableHead>
          <DataTableHead numeric>Hours left</DataTableHead>
          <DataTableHead className="pr-6">Flags</DataTableHead>
        </DataTableRow>
      </DataTableHeader>
      <DataTableBody>
        {items.map((item) => {
          const days = daysInStage(item.stageSince, today, timeZone);
          return (
            <DataTableRow key={item.id}>
              <DataTableCell className="pl-6 whitespace-normal">
                <div className="flex min-w-0 items-start gap-2.5">
                  <Chip className="mt-px shrink-0 font-mono text-[11px]">{item.key}</Chip>
                  <Link href={`?item=${item.id}`} scroll={false} className="min-w-0 font-medium text-ink underline-offset-4 hover:underline">
                    {item.title}
                  </Link>
                </div>
              </DataTableCell>
              <DataTableCell>
                {item.assigneeName ? (
                  <span className="flex items-center gap-2">
                    <Avatar name={item.assigneeName} size="sm" />
                    <span className="text-ink">{item.assigneeName}</span>
                  </span>
                ) : (
                  <span className="text-ink-3">Unassigned</span>
                )}
              </DataTableCell>
              <DataTableCell>
                <span className="flex flex-col items-start gap-1">
                  <StageBadge stage={item.stage as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8} />
                  {item.stage < 8 ? <span className="num text-xs text-ink-3">{days} working day{days === 1 ? "" : "s"}</span> : null}
                </span>
              </DataTableCell>
              <DataTableCell>{formatDue(item.dueDate)}</DataTableCell>
              <DataTableCell numeric>{item.remainingH ?? item.estimateH ?? "–"}</DataTableCell>
              <DataTableCell className="pr-6 whitespace-normal">
                <FlagBadges flags={flagsFor(item, project, today, timeZone)} />
              </DataTableCell>
            </DataTableRow>
          );
        })}
      </DataTableBody>
    </DataTable>
  );
}

