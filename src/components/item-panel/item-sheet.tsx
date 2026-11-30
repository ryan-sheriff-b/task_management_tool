"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

const CONTENT_CLASS =
  "w-full gap-0 overflow-y-auto border-l border-border bg-card p-0 sm:max-w-[540px] data-[side=right]:sm:max-w-[540px]";

/**
 * Side sheet for `?item=<id>`. Closing hides it at once (no wait for the server), then removes
 * the `item` parameter in the background and keeps the rest of the URL.
 */
export function ItemSheet({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(true);

  function close() {
    setOpen(false);
    const params = new URLSearchParams(searchParams.toString());
    params.delete("item");
    params.delete("hist");
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  return (
    <Sheet open={open} onOpenChange={(next) => (next ? undefined : close())}>
      <SheetContent side="right" className={CONTENT_CLASS}>
        <SheetHeader className="gap-1.5 border-b border-border p-6 pr-14">
          <SheetTitle className="text-lg leading-snug font-semibold tracking-[-0.01em] text-ink">{title}</SheetTitle>
          <SheetDescription className="text-[13px] text-ink-3">{description}</SheetDescription>
        </SheetHeader>
        {children}
      </SheetContent>
    </Sheet>
  );
}

function Bone({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-md bg-control motion-reduce:animate-none ${className}`} />;
}

/** Skeleton body shown while an item's data loads. */
function PanelSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-5 p-6">
      <div className="grid grid-cols-2 gap-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex flex-col gap-1.5">
            <Bone className="h-3 w-20" />
            <Bone className="h-4 w-28" />
          </div>
        ))}
      </div>
      <Bone className="h-8 w-full" />
      <Bone className="h-24 w-full" />
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="flex gap-3">
          <Bone className="h-3 w-20" />
          <Bone className="h-3 flex-1" />
        </div>
      ))}
    </div>
  );
}

/** Loading state of the panel (Suspense fallback on the server, and the optimistic sheet). */
export function ItemSheetSkeleton({ onClose }: { onClose?: () => void }) {
  return (
    <Sheet open onOpenChange={(next) => (next ? undefined : onClose?.())}>
      <SheetContent side="right" className={CONTENT_CLASS} aria-busy="true">
        <SheetHeader className="gap-1.5 border-b border-border p-6 pr-14">
          <SheetTitle className="text-lg leading-snug font-semibold text-ink">Loading item…</SheetTitle>
          <SheetDescription className="sr-only">The item details are loading.</SheetDescription>
          <Bone className="h-3 w-40" />
        </SheetHeader>
        <PanelSkeleton />
      </SheetContent>
    </Sheet>
  );
}

const SAFETY_TIMEOUT_MS = 15_000;

/**
 * Opens the panel the moment an item link (`?item=<id>` on the same page) is clicked, with a
 * skeleton, instead of waiting for the server round trip. Hands over to the real panel (or its
 * server-side skeleton) as soon as the URL changes. Mounted once in the app layout.
 */
export function OptimisticItemSheet() {
  const searchParams = useSearchParams();
  const currentItem = searchParams.get("item");
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement) || (anchor.target && anchor.target !== "_self")) return;
      const next = new URL(anchor.href, window.location.href);
      if (next.origin !== window.location.origin || next.pathname !== window.location.pathname) return;
      const item = next.searchParams.get("item");
      const now = new URLSearchParams(window.location.search).get("item");
      if (item && item !== now) setPending(item);
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // Never leave a skeleton up if the navigation was cancelled or failed.
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setPending(null), SAFETY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [pending]);

  // Once the URL shows the clicked item, the server-rendered panel has taken over.
  const showing = pending !== null && pending !== currentItem;
  return showing ? <ItemSheetSkeleton onClose={() => setPending(null)} /> : null;
}
