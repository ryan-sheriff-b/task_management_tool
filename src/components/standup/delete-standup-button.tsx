"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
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
import { deleteStandup } from "@/app/(app)/standup/actions";

/**
 * Delete control for a standup session, shown to system admins only (UX; RLS enforces it).
 * Asks for confirmation first. `redirectTo` is used when deleting from the standup page itself.
 */
export function DeleteStandupButton({
  sessionId,
  label,
  redirectTo,
  size = "icon-sm",
}: {
  sessionId: string;
  /** e.g. "Tue 1 Dec · Everyone", used in the confirmation text and accessible name. */
  label: string;
  redirectTo?: string;
  size?: "icon-sm" | "sm";
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const [state, formAction, pending] = useActionState(async (previous: ActionResult, formData: FormData) => {
    const result = await deleteStandup(previous, formData);
    if (result?.ok) {
      setOpen(false);
      if (redirectTo) router.push(redirectTo);
      else router.refresh();
    }
    return result;
  }, null);
  const error = !pending && state && !state.ok ? state.error : null;

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size={size}
        onClick={() => setOpen(true)}
        aria-label={`Delete standup ${label}`}
        title="Delete standup"
        className="text-ink-3 hover:text-critical"
      >
        <Trash2 aria-hidden="true" />
        {size === "sm" ? "Delete" : null}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this standup?</DialogTitle>
            <DialogDescription>
              {label}. Its attendance, timings, parking lot and summary are removed for everyone. People&apos;s daily
              updates are kept. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <form action={formAction} aria-label="Delete standup" className="flex flex-col gap-3">
            <input type="hidden" name="sessionId" value={sessionId} />
            <p role="status" aria-live="polite" className={error ? "flex items-center gap-2 text-xs text-ink-2" : "sr-only"}>
              {error ? <Dot tone="critical" /> : null}
              <span>{pending ? "Deleting…" : (error ?? "")}</span>
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
                Cancel
              </Button>
              <SubmitButton variant="destructive" pendingLabel="Deleting…">
                Delete standup
              </SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
