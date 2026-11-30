import Link from "next/link";
import type { ReactNode } from "react";
import { getProfile } from "@/lib/auth/guards";
import { Button } from "@/components/ui/button";

// Rendered without Suspense so auth interrupts (forbidden/redirect) set the real HTTP status.
// The proxy already redirects signed-out users; the guards are a second check; RLS is the real gate.
export default async function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10">{children}</main>
    </div>
  );
}

async function AppHeader() {
  const profile = await getProfile();
  const isAdmin = profile.global_role === "system_admin";

  return (
    <header className="border-b bg-background">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
        <div className="flex flex-wrap items-center gap-8">
          <Link href="/my-day" className="text-2xl font-semibold tracking-tight">
            StandupHub
          </Link>
          <nav aria-label="Main" className="flex flex-wrap gap-6 text-lg">
            <Link href="/my-day" className="underline-offset-4 hover:underline">
              My Day
            </Link>
            <Link href="/teams" className="underline-offset-4 hover:underline">
              Teams
            </Link>
            <Link href="/projects" className="underline-offset-4 hover:underline">
              Projects
            </Link>
            {isAdmin ? (
              <Link href="/admin" className="underline-offset-4 hover:underline">
                Admin
              </Link>
            ) : null}
          </nav>
        </div>

        <div className="flex items-center gap-4">
          <span className="text-lg font-medium">{profile.name}</span>
          <form action="/auth/signout" method="post">
            <Button type="submit" variant="outline" size="lg" className="text-base">
              Sign out
            </Button>
          </form>
        </div>
      </div>
    </header>
  );
}
