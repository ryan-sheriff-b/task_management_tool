"use client";

import { useActionState, useState, type ReactNode } from "react";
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

type ServerAction = (previous: ActionResult, formData: FormData) => Promise<ActionResult>;

/**
 * A button that asks "Are you sure?" in a dialog before running a Server Action with the given
 * hidden fields. On success the dialog closes and the action's message is shown as a toast; on
 * failure the (safe) error stays in the dialog. The action and RLS still decide; this is UX only.
 */
export function ConfirmActionButton({
  action,
  fields,
  label,
  ariaLabel,
  title,
  description,
  confirmLabel,
  pendingLabel = "Saving…",
  destructive = false,
  icon,
  variant = "outline",
  size = "sm",
}: {
  action: ServerAction;
  /** Hidden form fields sent to the action. */
  fields: Record<string, string>;
  label: string;
  ariaLabel?: string;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  pendingLabel?: string;
  destructive?: boolean;
  icon?: ReactNode;
  variant?: "outline" | "ghost" | "destructive";
  size?: "sm" | "default";
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(async (previous: ActionResult, formData: FormData) => {
    const result = await action(previous, formData);
    if (result?.ok) {
      setOpen(false);
      if (result.message) toast.success(result.message);
    }
    return result;
  }, null);
  const error = !pending && state && !state.ok ? state.error : null;

  return (
    <>
      <Button type="button" variant={variant} size={size} onClick={() => setOpen(true)} aria-label={ariaLabel ?? label}>
        {icon}
        {label}
      </Button>
      <Dialog open={open} onOpenChange={(next) => (pending ? undefined : setOpen(next))}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <form action={formAction} aria-label={title} className="flex flex-col gap-3">
            {Object.entries(fields).map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
            <p role="status" aria-live="polite" className={error ? "flex items-center gap-2 text-xs text-ink-2" : "sr-only"}>
              {error ? <Dot tone="critical" /> : null}
              <span>{pending ? pendingLabel : (error ?? "")}</span>
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
                Cancel
              </Button>
              <SubmitButton variant={destructive ? "destructive" : "default"} pendingLabel={pendingLabel}>
                {confirmLabel}
              </SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
