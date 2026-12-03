"use client";

import { useActionState, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SubmitButton } from "@/components/submit-button";
import { Dot } from "@/components/dash/pill";
import type { ActionResult } from "@/lib/actions/result";
import { deleteItem } from "@/app/(app)/items/actions";

/**
 * "Delete task" for the project's Lead or a system admin (UX only; RLS decides). Permanent, so the
 * dialog lists what goes with the task and asks for the task key. On success the item panel closes.
 */
export function DeleteItemButton({
  itemId,
  itemKey,
  title,
  historyCount,
  blockerCount,
}: {
  itemId: string;
  itemKey: string;
  title: string;
  historyCount: number;
  blockerCount: number;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [state, formAction, pending] = useActionState(async (previous: ActionResult, formData: FormData) => {
    const result = await deleteItem(previous, formData);
    if (result?.ok) {
      setOpen(false);
      toast.success(result.message ?? `${itemKey} deleted.`);
      const params = new URLSearchParams(searchParams.toString());
      params.delete("item");
      params.delete("hist");
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    }
    return result;
  }, null);
  const error = !pending && state && !state.ok ? state.error : null;
  const matches = typed.trim().toUpperCase() === itemKey.toUpperCase();

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setTyped("");
          setOpen(true);
        }}
        className="self-start text-critical hover:bg-critical/10 hover:text-critical"
      >
        <Trash2 aria-hidden="true" />
        Delete task
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Are you sure you want to delete {itemKey}?</DialogTitle>
            <DialogDescription>
              “{title}” will be removed for everyone, together with its history ({historyCount} event
              {historyCount === 1 ? "" : "s"}) and {blockerCount} blocker{blockerCount === 1 ? "" : "s"}. This cannot be
              undone. A record of the deletion is kept in the audit log.
            </DialogDescription>
          </DialogHeader>
          <form action={formAction} aria-label={`Delete ${itemKey}`} className="flex flex-col gap-3">
            <input type="hidden" name="itemId" value={itemId} />
            <label className="flex flex-col gap-1.5 text-xs font-medium text-ink-2">
              <span>
                Type <span className="font-mono text-ink">{itemKey}</span> to confirm
              </span>
              <Input
                name="confirmKey"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                autoFocus
                maxLength={20}
                className="font-mono uppercase"
              />
            </label>
            <p role="status" aria-live="polite" className={error ? "flex items-start gap-2 text-xs text-ink-2" : "sr-only"}>
              {error ? <Dot tone="critical" className="mt-1" /> : null}
              <span>{pending ? "Deleting…" : (error ?? "")}</span>
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
                Cancel
              </Button>
              <SubmitButton variant="destructive" pendingLabel="Deleting…" disabled={!matches}>
                Delete permanently
              </SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
