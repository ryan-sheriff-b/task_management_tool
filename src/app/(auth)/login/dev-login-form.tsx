"use client";

import { useActionState } from "react";
import { sendDevMagicLink, type DevLoginState } from "./actions";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SubmitButton } from "@/components/submit-button";

const initialState: DevLoginState = { ok: false };

export function DevLoginForm({ defaultEmail }: { defaultEmail?: string }) {
  const [state, formAction, pending] = useActionState(sendDevMagicLink, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="dev-email" className="text-[13px] text-ink-2">
          Email
        </Label>
        <Input
          id="dev-email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={defaultEmail}
          required
        />
      </div>
      <SubmitButton variant="outline" size="lg" disabled={pending} className="w-full">
        {pending ? "Sending..." : "Send magic link"}
      </SubmitButton>

      {state.ok ? (
        <p role="status" className="text-[13px] text-ink-3">
          Check Mailpit at http://127.0.0.1:54324 for your sign-in link.
        </p>
      ) : null}
      {state.error ? (
        <p role="alert" className="tone-critical tint rounded-[10px] p-3 text-[13px] text-ink">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
