"use client";

import { Button } from "@/components/ui/button";

// Fallback for unexpected errors in the signed-in app. Never shows error details to the user;
// the server logs them with context.
export default function AppError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-4xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="text-lg text-muted-foreground">Please try again. If it keeps happening, tell your administrator.</p>
      <Button onClick={() => retry()} size="lg" className="w-fit text-base">
        Try again
      </Button>
    </section>
  );
}
