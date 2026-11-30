"use client";

import { useActionState } from "react";
import { sendDevMagicLink, type DevLoginState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const initialState: DevLoginState = { ok: false };

export function DevLoginForm() {
  const [state, formAction, pending] = useActionState(sendDevMagicLink, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="dev-email" className="text-base">
          Email
        </Label>
        <Input
          id="dev-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          className="h-11 text-base"
        />
      </div>
      <Button type="submit" variant="outline" size="lg" disabled={pending} className="h-11 text-base">
        {pending ? "Sending..." : "Send magic link"}
      </Button>

      {state.ok ? (
        <p role="status" className="text-base text-muted-foreground">
          Check Mailpit at http://127.0.0.1:54324 for your sign-in link.
        </p>
      ) : null}
      {state.error ? (
        <p role="alert" className="text-base text-destructive">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
