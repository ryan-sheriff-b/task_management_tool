"use client";

import type { ComponentProps, ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

type Props = Omit<ComponentProps<typeof Button>, "type"> & {
  /** Optional text while the form is submitting, e.g. "Saving…". Defaults to the normal label. */
  pendingLabel?: ReactNode;
};

/**
 * Submit button for any form with a Server Action (ActionForm, sign-in, invitations).
 * While the action runs it is disabled, shows a spinner and sets aria-busy, so every
 * click gets immediate feedback and cannot be sent twice.
 */
export function SubmitButton({ children, pendingLabel, disabled, ...props }: Props) {
  const { pending } = useFormStatus();
  return (
    <Button {...props} type="submit" disabled={pending || disabled} aria-busy={pending || undefined}>
      {pending ? (
        <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
      ) : null}
      {pending && pendingLabel ? pendingLabel : children}
    </Button>
  );
}
