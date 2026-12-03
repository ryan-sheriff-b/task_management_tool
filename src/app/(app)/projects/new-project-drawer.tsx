"use client";

import { useActionState, useState } from "react";
import { Plus } from "lucide-react";
import { Field } from "@/components/field";
import { SubmitButton } from "@/components/submit-button";
import { Dot } from "@/components/dash/pill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PROJECT_DESCRIPTION_MAX } from "@/lib/validation/setup";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { createProject } from "./actions";

const CONTENT_CLASS =
  "w-full gap-0 overflow-y-auto border-l border-border bg-card p-0 sm:max-w-[440px] data-[side=right]:sm:max-w-[440px]";

/**
 * "New project" button for the Projects header (system admins). Opens a right-side drawer with the
 * create form; on success the action redirects to the new project. RLS still decides who may create.
 */
export function NewProjectDrawer() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" />
        New project
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className={CONTENT_CLASS}>
          <SheetHeader className="gap-1.5 border-b border-border p-6 pr-14">
            <SheetTitle className="text-lg leading-snug font-semibold tracking-[-0.01em] text-ink">New project</SheetTitle>
            <SheetDescription className="text-[13px] text-ink-3">
              Create the project, then add a project lead on its Members tab.
            </SheetDescription>
          </SheetHeader>
          <NewProjectForm onCancel={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </>
  );
}

function NewProjectForm({ onCancel }: { onCancel: () => void }) {
  const [state, formAction, pending] = useActionState(createProject, null);
  const error = !pending && state && !state.ok ? state.error : null;

  return (
    <form action={formAction} aria-label="New project" className="flex flex-1 flex-col">
      <fieldset disabled={pending} className="flex flex-col gap-4 p-6">
        <Field label="Key">
          <Input
            name="key"
            required
            autoFocus
            pattern="[A-Za-z][A-Za-z0-9]{1,9}"
            title="2–10 letters or digits, starting with a letter"
            maxLength={10}
            placeholder="e.g. PAY"
            className="font-mono uppercase"
          />
          <span className="text-[11px] font-normal text-ink-3">2–10 letters or digits; used in task keys like PAY-12.</span>
        </Field>
        <Field label="Name">
          <Input name="name" required maxLength={120} placeholder="e.g. Payments revamp" />
        </Field>
        <p className="rounded-[10px] border border-border bg-control px-3 py-2.5 text-xs text-ink-2">
          The client code is generated automatically in order (e.g. <span className="font-mono text-ink">INT-0004</span>) and
          cannot be changed.
        </p>
        <Field label="RL Project ID (optional)">
          <Input
            name="rocketlaneProjectId"
            maxLength={50}
            pattern="[A-Za-z0-9_\-]{1,50}"
            title="Letters, digits, - or _ (up to 50)"
            placeholder="e.g. 102345"
            autoComplete="off"
            className="font-mono"
          />
          <span className="text-[11px] font-normal text-ink-3">The project&apos;s ID in Rocketlane, if it has one. Must be unique.</span>
        </Field>
        <Field label="Description (optional)">
          <Textarea
            name="description"
            maxLength={PROJECT_DESCRIPTION_MAX}
            rows={4}
            placeholder="Goal, scope, key contacts…"
            className="text-[13px] leading-relaxed"
          />
        </Field>
      </fieldset>

      <p role="status" aria-live="polite" className={error ? "mx-6 flex items-start gap-2 text-xs text-ink-2" : "sr-only"}>
        {error ? <Dot tone="critical" className="mt-1" /> : null}
        <span>{pending ? "Creating…" : (error ?? "")}</span>
      </p>

      <SheetFooter className="mt-auto flex-row justify-end gap-2 border-t border-border p-6">
        <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        <SubmitButton pendingLabel="Creating…">Create project</SubmitButton>
      </SheetFooter>
    </form>
  );
}
