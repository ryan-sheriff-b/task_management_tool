"use client";

import { useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

const CONTENT_CLASS =
  "w-full gap-0 overflow-y-auto border-l border-border bg-card p-0 sm:max-w-[440px] data-[side=right]:sm:max-w-[440px]";

/**
 * A button that opens a right-side drawer with server-rendered content (lists and ActionForms).
 * The drawer stays open after a form succeeds, so the updated list is visible; close it with ✕,
 * Esc or a click outside.
 */
export function SideDrawer({
  label,
  title,
  description,
  children,
}: {
  /** Button text, e.g. "Log leave". */
  label: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" />
        {label}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className={CONTENT_CLASS}>
          <SheetHeader className="gap-1.5 border-b border-border p-6 pr-14">
            <SheetTitle className="text-lg leading-snug font-semibold tracking-[-0.01em] text-ink">{title}</SheetTitle>
            {description ? <SheetDescription className="text-[13px] text-ink-3">{description}</SheetDescription> : null}
          </SheetHeader>
          <div className="p-6">{children}</div>
        </SheetContent>
      </Sheet>
    </>
  );
}
