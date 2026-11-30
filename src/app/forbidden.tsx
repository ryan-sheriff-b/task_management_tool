import Link from "next/link";

export default function Forbidden() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="flex max-w-lg flex-col gap-4 text-center">
        <p className="text-lg font-medium text-muted-foreground">403</p>
        <h1 className="text-4xl font-semibold tracking-tight">You don&apos;t have access</h1>
        <p className="text-lg text-muted-foreground">
          This page is not available to your account. If you think this is a mistake, ask a project
          manager to add you.
        </p>
        <Link href="/my-day" className="text-lg underline-offset-4 hover:underline">
          Go to My Day
        </Link>
      </div>
    </main>
  );
}
