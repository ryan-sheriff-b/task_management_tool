"use client";

import type { ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/** Side sheet for `?item=<id>`. Closing removes the `item` parameter and keeps the rest. */
export function ItemSheet({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function close() {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("item");
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  return (
    <Sheet open onOpenChange={(open) => (open ? undefined : close())}>
      <SheetContent
        side="right"
        className="w-full gap-0 overflow-y-auto border-l border-border bg-card p-0 sm:max-w-[540px] data-[side=right]:sm:max-w-[540px]"
      >
        <SheetHeader className="gap-1.5 border-b border-border p-6 pr-14">
          <SheetTitle className="text-lg leading-snug font-semibold tracking-[-0.01em] text-ink">{title}</SheetTitle>
          <SheetDescription className="text-[13px] text-ink-3">{description}</SheetDescription>
        </SheetHeader>
        {children}
      </SheetContent>
    </Sheet>
  );
}
