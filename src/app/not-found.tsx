import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="relative z-[1] flex min-h-screen items-center justify-center p-6">
      <section className="surface flex w-full max-w-[420px] flex-col items-center gap-3 p-8 text-center">
        <p aria-hidden="true" className="num text-5xl font-semibold tracking-tight text-ink-3">404</p>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Page not found</h1>
        <p className="text-[13px] text-ink-3">
          The page you are looking for does not exist or has moved.
        </p>
        <Link href="/my-day" className={buttonVariants({ variant: "outline", className: "mt-3" })}>
          Go to My Day
        </Link>
      </section>
    </main>
  );
}
