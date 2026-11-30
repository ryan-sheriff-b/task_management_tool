import type { ReactNode } from "react";
import { getProfile } from "@/lib/auth/guards";
import { TopBar } from "@/components/shell/top-bar";

// Rendered without Suspense so auth interrupts (forbidden/redirect) set the real HTTP status.
// The proxy already redirects signed-out users; the guards are a second check; RLS is the real gate.
export default async function AppLayout({ children }: { children: ReactNode }) {
  const profile = await getProfile();

  return (
    <div className="flex min-h-screen flex-col">
      <TopBar
        name={profile.name}
        email={profile.email}
        isSysadmin={profile.global_role === "system_admin"}
      />
      <main className="relative z-[1] mx-auto flex w-full max-w-[1360px] flex-1 flex-col gap-6 p-6">
        {children}
      </main>
    </div>
  );
}
