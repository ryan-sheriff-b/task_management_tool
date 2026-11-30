import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** A styled native <select>: works in plain forms and Server Actions without client JS. Matches ui/input. */
export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-9 w-full min-w-0 rounded-[10px] border border-border bg-control px-3 text-sm text-ink outline-none transition-colors",
        "hover:border-border-hover focus-visible:border-focus focus-visible:ring-3 focus-visible:ring-focus/40",
        "disabled:cursor-not-allowed disabled:opacity-50 [&_option]:bg-card [&_option]:text-ink",
        className,
      )}
      {...props}
    />
  );
}
