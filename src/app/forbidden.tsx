import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function Forbidden() {
  return (
    <main className="relative z-[1] flex min-h-screen items-center justify-center p-6">
      <section className="surface flex w-full max-w-[420px] flex-col items-center gap-3 p-8 text-center">
        <p aria-hidden="true" className="num text-5xl font-semibold tracking-tight text-ink-3">403</p>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">You don&apos;t have access</h1>
        <p className="text-[13px] text-ink-3">
          This page is not available to your account. If you think this is a mistake, ask a project
          manager to add you.
        </p>
        <Link href="/my-day" className={buttonVariants({ variant: "outline", className: "mt-3" })}>
          Go to My Day
        </Link>
      </section>
    </main>
  );
}
