import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

type PanelProps = {
  title?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  /** Set false for edge-to-edge content such as tables. The header keeps its own inset. */
  padded?: boolean
}

/** Card with a head row (title, subtitle, actions) and a body. Title is an h2. */
export function Panel({ title, subtitle, actions, children, className, padded = true }: PanelProps) {
  const hasHead = Boolean(title || subtitle || actions)
  return (
    <section className={cn("surface min-w-0", padded && "p-6", className)}>
      {hasHead ? (
        <div className={cn("flex flex-wrap items-start justify-between gap-x-4 gap-y-3 mb-[18px]", !padded && "px-6 pt-6")}>
          <div className="min-w-0 flex-[1_1_16rem]">
            {title ? (
              <h2 className="text-[15px] leading-snug font-semibold tracking-[-0.01em] text-ink">{title}</h2>
            ) : null}
            {subtitle ? <p className="mt-[3px] text-xs text-ink-3">{subtitle}</p> : null}
          </div>
          {actions ? <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  )
}
