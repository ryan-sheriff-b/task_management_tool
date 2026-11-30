import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A labelled form field. Wraps the control in its <label>, so no id wiring is needed. */
export function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("flex flex-col gap-1.5 text-base font-medium", className)}>
      <span>{label}</span>
      {children}
    </label>
  );
}
