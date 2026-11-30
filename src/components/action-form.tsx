"use client";

import { useActionState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/lib/actions/result";

type Props = {
  action: (previous: ActionResult, formData: FormData) => Promise<ActionResult>;
  children: ReactNode;
  className?: string;
  /** Accessible name for the form, e.g. "Add member". */
  label: string;
  /** Lets controls elsewhere (e.g. other table cells) join this form via their `form` attribute. */
  id?: string;
};

/**
 * A form bound to a Server Action that returns ActionResult. Disables its controls while
 * pending and shows the result inline (announced to screen readers).
 */
export function ActionForm({ action, children, className, label, id }: Props) {
  const [state, formAction, pending] = useActionState(action, null);

  return (
    <form id={id} action={formAction} aria-label={label} className={className}>
      <fieldset disabled={pending} className={cn("contents")}>
        {children}
      </fieldset>
      <p
        role="status"
        aria-live="polite"
        className={cn(
          "basis-full text-base",
          state?.ok === false ? "text-destructive" : "text-muted-foreground",
          !state && "sr-only",
        )}
      >
        {pending ? "Saving…" : state ? (state.ok ? (state.message ?? "Saved.") : state.error) : ""}
      </p>
    </form>
  );
}
