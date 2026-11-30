import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { FlagBadges, formatDue } from "@/components/bucket/bucket-list";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { WorkItem } from "@/lib/data/items";
import type { ProjectDetail, ProjectMember } from "@/lib/data/projects";
import { effectiveRemaining, roundHours } from "@/lib/domain/availability";
import { daysInStage, flagsFor } from "@/lib/domain/flags";
import { STAGES, stageName } from "@/lib/domain/stages";
import { createItem } from "@/app/(app)/items/actions";

// Project items (FR-ITEM-01) and stage counts with hours per stage (FR-SDLC-05).
// Items are edited in the item panel (`?item=<id>`), which applies the same RLS rules.

const inputClass = "h-10 text-base";

export function StageCounts({ project, items }: { project: ProjectDetail; items: WorkItem[] }) {
  const rows = STAGES.map((stage) => {
    const inStage = items.filter((i) => i.stage === stage.id);
    const hours = inStage.reduce(
      (sum, i) =>
        sum +
        (stage.id === 8
          ? 0
          : effectiveRemaining({ remainingH: i.remainingH, estimateH: i.estimateH, defaultEstimateH: project.defaultEstimateH }).hours),
      0,
    );
    return { stage, count: inStage.length, hours };
  });

  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-3xl font-semibold tracking-tight">Stages</h2>
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        {rows.map(({ stage, count, hours }) => (
          <li key={stage.id} className="flex flex-col gap-1 rounded-lg border p-3">
            <span className="text-base font-medium">{stage.name}</span>
            <span className="text-3xl font-semibold">{count}</span>
            <span className="text-sm text-muted-foreground">
              {stage.id === 8 ? "closed (last 100)" : `${roundHours(hours)} h left`}
            </span>
          </li>
        ))}
      </ol>
    </section>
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
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-3xl font-semibold tracking-tight">Items</h2>
        <p className="text-lg text-muted-foreground">
          Open an item to change its stage or hours and to see its history. Items are never deleted; close them by
          moving them to Done.
        </p>
      </div>

      {canCreate ? (
        <ActionForm action={createItem} label="Add item" className="flex flex-wrap items-end gap-3 rounded-xl border p-4">
          <input type="hidden" name="projectId" value={project.id} />
          <Field label="Title" className="min-w-72 flex-1">
            <Input name="title" required maxLength={300} className={inputClass} />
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
            <Input name="estimateH" type="number" min="0" step="0.25" className={`${inputClass} w-28`} />
          </Field>
          <Field label="Due date">
            <Input name="dueDate" type="date" className={inputClass} />
          </Field>
          <Field label="External ref">
            <Input name="externalRef" maxLength={100} className={`${inputClass} w-36`} />
          </Field>
          <Button type="submit" size="lg" className="h-10 text-base">
            Add item
          </Button>
        </ActionForm>
      ) : null}

      {open.length === 0 ? (
        <p className="text-lg text-muted-foreground">No open items.</p>
      ) : (
        <ItemTable items={open} project={project} today={today} timeZone={timeZone} />
      )}

      {closed.length > 0 ? (
        <details className="text-lg">
          <summary className="cursor-pointer font-medium">Recently closed ({closed.length})</summary>
          <div className="mt-3">
            <ItemTable items={closed} project={project} today={today} timeZone={timeZone} />
          </div>
        </details>
      ) : null}
    </section>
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
    <Table className="text-lg">
      <TableHeader>
        <TableRow>
          <TableHead className="text-base">Item</TableHead>
          <TableHead className="text-base">Assignee</TableHead>
          <TableHead className="text-base">Stage</TableHead>
          <TableHead className="text-base">Due</TableHead>
          <TableHead className="text-base">Hours left</TableHead>
          <TableHead className="text-base">Flags</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item) => {
          const days = daysInStage(item.stageSince, today, timeZone);
          return (
            <TableRow key={item.id}>
              <TableCell className="max-w-md whitespace-normal">
                <Link href={`?item=${item.id}`} scroll={false} className="underline-offset-4 hover:underline">
                  <span className="font-mono text-muted-foreground">{item.key}</span> {item.title}
                </Link>
              </TableCell>
              <TableCell>{item.assigneeName ?? "Unassigned"}</TableCell>
              <TableCell>
                {stageName(item.stage)}
                {item.stage < 8 ? <span className="text-sm text-muted-foreground"> · {days}d</span> : null}
              </TableCell>
              <TableCell>{formatDue(item.dueDate)}</TableCell>
              <TableCell>{item.remainingH ?? item.estimateH ?? "–"}</TableCell>
              <TableCell>
                <FlagBadges flags={flagsFor(item, project, today, timeZone)} />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
