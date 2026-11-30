"use client";

import { Panel } from "@/components/dash/panel";
import { EmptyState } from "@/components/dash/empty-state";
import { Button } from "@/components/ui/button";

// Fallback for unexpected errors in the signed-in app. Never shows error details to the user;
// the server logs them with context.
export default function AppError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <Panel>
      <EmptyState
        headingLevel={2}
        title="Something went wrong"
        body="Please try again. If it keeps happening, tell your administrator."
        action={
          <Button onClick={() => retry()} className="mt-1">
            Try again
          </Button>
        }
      />
    </Panel>
  );
}
