"use client";

import { useActionState, useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { SubmitButton } from "@/components/submit-button";
import { Dot } from "@/components/dash/pill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DatePicker } from "@/components/date-picker";
import { dueDateRange } from "@/lib/domain/dates";
import { TASK_DESCRIPTION_MAX } from "@/lib/validation/setup";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { ActionResult } from "@/lib/actions/result";
import { STAGES } from "@/lib/domain/stages";
import { createItem } from "@/app/(app)/items/actions";

const CONTENT_CLASS =
  "w-full gap-0 overflow-y-auto border-l border-border bg-card p-0 sm:max-w-[480px] data-[side=right]:sm:max-w-[480px]";

type Member = { userId: string; name: string };

/**
 * "Add work item" button that opens a right-side drawer with the create form (FR-ITEM-01).
 * On success the drawer closes; the form is unmounted with it, so it is empty next time.
 * The planned limit and permissions are checked by the action and by RLS, as before.
 */
export function AddItemDrawer({ projectId, members, today }: { projectId: string; members: Member[]; today: string }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" />
        Add work item
      </Button>
      <AddItemSheet open={open} onOpenChange={setOpen} projectId={projectId} members={members} today={today} />
    </>
  );
}

/** The drawer itself, controlled by the caller (e.g. a phase column's "+" opens it with that phase). */
export function AddItemSheet({
  open,
  onOpenChange,
  projectId,
  members,
  today,
  defaultStage = 1,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  members: Member[];
  today: string;
  /** Phase pre-selected in the form (1–7). */
  defaultStage?: number;
}) {
  const phase = STAGES.find((s) => s.id === defaultStage);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className={CONTENT_CLASS}>
        <SheetHeader className="gap-1.5 border-b border-border p-6 pr-14">
          <SheetTitle className="text-lg leading-snug font-semibold tracking-[-0.01em] text-ink">
            {defaultStage > 1 && phase ? `Add work item to ${phase.name}` : "Add work item"}
          </SheetTitle>
          <SheetDescription className="text-[13px] text-ink-3">
            New tasks start in a phase with status To do or In progress. Phases 2–7 count toward the assignee&apos;s
            planned load.
          </SheetDescription>
        </SheetHeader>
        <AddItemForm
          key={defaultStage}
          projectId={projectId}
          members={members}
          today={today}
          defaultStage={defaultStage}
          onDone={() => onOpenChange(false)}
        />
      </SheetContent>
    </Sheet>
  );
}

function AddItemForm({
  projectId,
  members,
  today,
  defaultStage,
  onDone,
}: {
  projectId: string;
  members: Member[];
  /** The user's today (YYYY-MM-DD): earliest due date offered. The server checks it too. */
  today: string;
  defaultStage: number;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState(async (previous: ActionResult, formData: FormData) => {
    const result = await createItem(previous, formData);
    if (result?.ok) {
      // The drawer closes on success, so confirm with a toast ("PAY-12 created.").
      toast.success(result.message ?? "Task created.");
      onDone();
    }
    return result;
  }, null);
  const error = !pending && state && !state.ok ? state.error : null;

  return (
    <form action={formAction} aria-label="Add work item" className="flex flex-1 flex-col">
      <fieldset disabled={pending} className="flex flex-col gap-4 p-6">
        <input type="hidden" name="projectId" value={projectId} />
        <Field label="Title">
          <Input name="title" required maxLength={300} autoFocus placeholder="What needs doing?" />
        </Field>
        <div className="grid grid-cols-2 gap-4">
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
          <Field label="Phase">
            <NativeSelect name="stage" defaultValue={String(defaultStage)}>
              {STAGES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} · {s.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Status">
            <NativeSelect name="status" defaultValue="todo">
              <option value="todo">To do</option>
              <option value="in_progress">In progress</option>
            </NativeSelect>
          </Field>
          <Field label="Estimate (h)">
            <Input name="estimateH" type="number" min="0.25" max="999" step="0.25" inputMode="decimal" placeholder="e.g. 4" />
          </Field>
          <Field label="Due date">
            <DatePicker name="dueDate" today={today} {...dueDateRange(today)} placeholder="No due date" aria-label="Due date" />
          </Field>
        </div>
        <Field label="Description (optional)">
          <Textarea
            name="description"
            maxLength={TASK_DESCRIPTION_MAX}
            rows={4}
            placeholder="Details, acceptance criteria, links…"
            className="text-[13px] leading-relaxed"
          />
        </Field>
        <Field label="External ref">
          <Input name="externalRef" maxLength={500} placeholder="e.g. JIRA-123 or https://…" />
        </Field>
      </fieldset>

      <p role="status" aria-live="polite" className={error ? "mx-6 flex items-start gap-2 text-xs text-ink-2" : "sr-only"}>
        {error ? <Dot tone="critical" className="mt-1" /> : null}
        <span>{pending ? "Saving…" : (error ?? "")}</span>
      </p>

      <SheetFooter className="mt-auto flex-row justify-end gap-2 border-t border-border p-6">
        <Button type="button" variant="outline" onClick={onDone} disabled={pending}>
          Cancel
        </Button>
        <SubmitButton pendingLabel="Adding…">Add item</SubmitButton>
      </SheetFooter>
    </form>
  );
}
