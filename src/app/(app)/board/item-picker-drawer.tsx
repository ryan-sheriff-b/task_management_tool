"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { StageBadge, StatusBadge } from "@/components/dash/stage-badge";
import { Chip } from "@/components/dash/pill";
import type { ItemStatus } from "@/lib/domain/stages";

const CONTENT_CLASS =
  "w-full gap-0 border-l border-border bg-card p-0 sm:max-w-[480px] data-[side=right]:sm:max-w-[480px]";

export type PickerItem = {
  id: string;
  key: string;
  title: string;
  projectKey: string;
  assigneeName: string | null;
  stage: number;
  status: ItemStatus;
  /** Link that opens the item panel (`?item=<id>`) and keeps the board's filters. */
  href: string;
};

/**
 * "+ Add" on the Open blockers panel: a drawer to search open tasks (key, title, project, assignee)
 * and open one. The item panel then has the blocker form, which checks permissions as usual.
 */
export function ItemPickerDrawer({ items }: { items: PickerItem[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const matches = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return items;
    return items.filter((i) => {
      const text = `${i.key} ${i.title} ${i.projectKey} ${i.assigneeName ?? "unassigned"}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [items, query]);

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" />
        Add
      </Button>
      <Sheet
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setQuery("");
        }}
      >
        <SheetContent side="right" className={CONTENT_CLASS}>
          <SheetHeader className="gap-1.5 border-b border-border p-6 pr-14">
            <SheetTitle className="text-lg leading-snug font-semibold tracking-[-0.01em] text-ink">Raise a blocker</SheetTitle>
            <SheetDescription className="text-[13px] text-ink-3">
              Find the blocked task and open it. Its panel has the blocker form.
            </SheetDescription>
          </SheetHeader>

          <div className="border-b border-border px-6 py-4">
            <label className="relative block">
              <span className="sr-only">Search tasks</span>
              <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" />
              <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by key, title, project or person"
                className="pl-9"
                autoFocus
              />
            </label>
            <p className="num mt-2 text-xs text-ink-3" aria-live="polite">
              {matches.length} of {items.length} open task{items.length === 1 ? "" : "s"}
            </p>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {matches.length === 0 ? (
              <p className="px-6 py-10 text-center text-[13px] text-ink-3">
                {items.length === 0 ? "No open tasks for these people." : "No tasks match your search."}
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {matches.map((i) => (
                  <li key={i.id}>
                    <Link
                      href={i.href}
                      scroll={false}
                      onClick={() => setOpen(false)}
                      className="flex flex-col gap-1.5 px-6 py-3 transition-colors hover:bg-row-hover focus-visible:bg-row-hover focus-visible:outline-none"
                    >
                      <span className="flex min-w-0 items-start gap-2">
                        <Chip className="mt-px shrink-0 font-mono text-[11px]">{i.key}</Chip>
                        <span className="min-w-0 text-[13px] font-medium text-ink">{i.title}</span>
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5 text-xs text-ink-3">
                        <StageBadge stage={i.stage} />
                        <StatusBadge status={i.status} />
                        <span>· {i.assigneeName ?? "Unassigned"}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
