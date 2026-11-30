import * as React from "react"
import { cn } from "cn"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-20 w-full rounded-[10px] border border-border bg-control px-3 py-2 text-sm text-ink transition-colors outline-none placeholder:text-ink-3 hover:border-border-hover focus-visible:border-focus focus-visible:ring-3 focus-visible:ring-focus/40 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-critical aria-invalid:ring-3 aria-invalid:ring-critical/20",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
