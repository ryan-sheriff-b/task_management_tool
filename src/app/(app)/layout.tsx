import { Suspense, type ReactNode } from "react";
import { getProfile } from "@/lib/auth/guards";
import { getViewer } from "@/lib/data/viewer";
import { TopBar } from "@/components/shell/top-bar";
import { OptimisticItemSheet } from "@/components/item-panel/item-sheet";
import {
  NavigationPendingProvider,
  PendingMain,
} from "@/components/shell/navigation-pending";

// Rendered without Suspense so auth interrupts (forbidden/redirect) set the real HTTP status.
// The proxy already redirects signed-out users; the guards are a second check; RLS is the real gate.
export default async function AppLayout({ children }: { children: ReactNode }) {
  const profile = await getProfile();
  // The Allocation tab is for system admins and project admins (the database enforces the same).
  let canAllocate = profile.global_role === "system_admin";
  if (!canAllocate) {
    try {
      canAllocate = (await getViewer()).adminProjectIds.size > 0;
    } catch {
      canAllocate = false; // a failed lookup only hides the tab; pages handle their own errors
    }
  }

  return (
    <NavigationPendingProvider>
      <div className="flex min-h-screen flex-col">
        <TopBar
          name={profile.name}
          email={profile.email}
          isSysadmin={profile.global_role === "system_admin"}
          canAllocate={canAllocate}
        />
        <main className="relative z-[1] mx-auto flex w-full max-w-[1360px] flex-1 flex-col gap-6 p-6">
          {/* Tab switches show a page skeleton until the new page arrives (no loading.tsx: keeps 403s). */}
          <PendingMain>{children}</PendingMain>
        </main>
        {/* Opens the item panel with a skeleton the moment an item link is clicked. */}
        <Suspense fallback={null}>
          <OptimisticItemSheet />
        </Suspense>
      </div>
    </NavigationPendingProvider>
  );
}
