"use client";

import { Check, Play, RotateCcw, Undo2 } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { setItemStatus } from "@/app/(app)/items/actions";
import { statusActions, type ItemStatus } from "@/lib/domain/stages";
import { cn } from "@/lib/utils";

const ICON: Record<string, React.ReactNode> = {
  Start: <Play aria-hidden="true" />,
  Done: <Check aria-hidden="true" />,
  "Back to To do": <Undo2 aria-hidden="true" />,
  Reopen: <RotateCcw aria-hidden="true" />,
};

/**
 * One-click status changes inside the phase (FR-ITEM-02): Start, Done, Back to To do, Reopen.
 * Show only to people who may edit the item; RLS enforces the same rule on the write.
 */
export function ItemStatusButtons({
  itemId,
  itemKey,
  status,
  className,
}: {
  itemId: string;
  itemKey: string;
  status: ItemStatus;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-start gap-1.5", className)}>
      {statusActions(status).map((a) => (
        <ActionForm key={a.to} action={setItemStatus} label={`${a.label}: ${itemKey}`} className="flex flex-col gap-1">
          <input type="hidden" name="itemId" value={itemId} />
          <input type="hidden" name="status" value={a.to} />
          <SubmitButton size="sm" variant={a.to === "done" ? "default" : "outline"} aria-label={`${a.label} ${itemKey}`}>
            {ICON[a.label]}
            {a.label}
          </SubmitButton>
        </ActionForm>
      ))}
    </div>
  );
}
