import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

type EmptyStateProps = {
  icon?: ReactNode
  title: string
  body?: ReactNode
  action?: ReactNode
  /** Use 2 when the empty state is the main content of a page (the page h1 is above it). */
  headingLevel?: 2 | 3
  className?: string
}

/** Centred placeholder: a 40px icon square, a title, a short body, and an optional action. */
export function EmptyState({ icon, title, body, action, headingLevel = 3, className }: EmptyStateProps) {
  const Heading = headingLevel === 2 ? "h2" : "h3"
  return (
    <div className={cn("flex flex-col items-center justify-center gap-3 px-4 py-10 text-center", className)}>
      {icon ? (
        <span aria-hidden="true" className="inline-grid size-10 place-items-center rounded-xl bg-control text-ink-3 [&>svg]:size-[18px]">
          {icon}
        </span>
      ) : null}
      <Heading className="text-[15px] leading-snug font-semibold tracking-[-0.01em] text-ink">{title}</Heading>
      {body ? <p className="max-w-sm text-[13px] text-ink-3">{body}</p> : null}
      {action ? <div className="mt-1">{action}</div> : null}
    </div>
  )
}
