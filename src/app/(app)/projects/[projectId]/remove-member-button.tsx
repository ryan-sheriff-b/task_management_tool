"use client";

import { useActionState, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SubmitButton } from "@/components/submit-button";
import { Dot } from "@/components/dash/pill";
import type { ActionResult } from "@/lib/actions/result";
import { removeProjectMember } from "../actions";

/**
 * Remove a project member after an "Are you sure?" step (FR-TEAM-02). Their open tasks in this
 * project are unassigned by the database (migration 0022); completed tasks keep their assignee.
 * Shown to project Leads and system admins only (UX; RLS enforces it).
 */
export function RemoveMemberButton({
  projectId,
  projectKey,
  userId,
  name,
  openTasks,
}: {
  projectId: string;
  projectKey: string;
  userId: string;
  name: string;
  /** Open tasks assigned to this person in this project. */
  openTasks: number;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(async (previous: ActionResult, formData: FormData) => {
    const result = await removeProjectMember(previous, formData);
    if (result?.ok) {
      setOpen(false);
      toast.success(result.message ?? "Member removed.");
    }
    return result;
  }, null);
  const error = !pending && state && !state.ok ? state.error : null;

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setOpen(true)}
        aria-label={`Remove ${name}`}
        className="text-ink-2 hover:text-critical"
      >
        Remove
      </Button>
      <Dialog open={open} onOpenChange={(next) => (pending ? undefined : setOpen(next))}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remove {name} from {projectKey}?</DialogTitle>
            <DialogDescription>
              {openTasks === 0
                ? `${name} has no open tasks in ${projectKey}. They will no longer see this project.`
                : `${name} has ${openTasks} open task${openTasks === 1 ? "" : "s"} in ${projectKey}. ${
                    openTasks === 1 ? "It" : "They"
                  } will be marked Unassigned so a Lead can give ${openTasks === 1 ? "it" : "them"} to someone else.`}{" "}
              Completed tasks keep their assignee. Each change is recorded in the task history.
            </DialogDescription>
          </DialogHeader>
          <form action={formAction} aria-label={`Remove ${name}`} className="flex flex-col gap-3">
            <input type="hidden" name="projectId" value={projectId} />
            <input type="hidden" name="userId" value={userId} />
            <p role="status" aria-live="polite" className={error ? "flex items-center gap-2 text-xs text-ink-2" : "sr-only"}>
              {error ? <Dot tone="critical" /> : null}
              <span>{pending ? "Removing…" : (error ?? "")}</span>
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
                Cancel
              </Button>
              <SubmitButton variant="destructive" pendingLabel="Removing…">
                {openTasks === 0 ? "Remove member" : "Remove and unassign"}
              </SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
