"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Loader2, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { PROJECT_SEARCH_MAX } from "@/lib/domain/project-search";

const DEBOUNCE_MS = 300;

/**
 * Project search box. Waits until typing pauses (300 ms), then updates `?q=` so the server
 * searches the database (key, name or client); the page number resets. Esc or ✕ clears it.
 * Sort and page size in the URL are kept.
 */
export function ProjectSearch({ initial }: { initial: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [value, setValue] = useState(initial);
  const [pending, startTransition] = useTransition();
  // The search last sent to the URL, and the URL value last seen: when the URL changes from
  // elsewhere (Back button, a link), the box follows it; our own updates never overwrite typing.
  const [sent, setSent] = useState(initial);
  const [seen, setSeen] = useState(initial);
  if (initial !== seen) {
    setSeen(initial);
    if (initial !== sent) {
      setSent(initial);
      setValue(initial);
    }
  }

  useEffect(() => {
    const next = value.trim();
    if (next === sent) return;
    const timer = window.setTimeout(() => {
      setSent(next);
      const params = new URLSearchParams(searchParams.toString());
      if (next) params.set("q", next);
      else params.delete("q");
      params.delete("page");
      const query = params.toString();
      startTransition(() => router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false }));
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [value, sent, pathname, router, searchParams]);

  return (
    <div role="search" className="relative w-full sm:w-72">
      <label htmlFor="project-search" className="sr-only">
        Search projects by key, name or client
      </label>
      {pending ? (
        <Loader2 aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 animate-spin text-ink-3 motion-reduce:animate-none" />
      ) : (
        <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" />
      )}
      <Input
        id="project-search"
        type="search"
        value={value}
        maxLength={PROJECT_SEARCH_MAX}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value) {
            e.preventDefault();
            setValue("");
          }
        }}
        placeholder="Search key, name or client"
        autoComplete="off"
        className="pr-9 pl-9 [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          onClick={() => setValue("")}
          aria-label="Clear search"
          className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-ink-3 transition-colors hover:bg-control-hover hover:text-ink"
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}
