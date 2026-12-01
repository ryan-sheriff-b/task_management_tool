import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

type PageHeaderProps = {
  title: ReactNode
  subtitle?: ReactNode
  eyebrow?: ReactNode
  actions?: ReactNode
  className?: string
}

/** Top of every page: eyebrow, the page title (h1), an optional subtitle, and actions on the right. */
export function PageHeader({ title, subtitle, eyebrow, actions, className }: PageHeaderProps) {
  return (
    <header className={cn("flex flex-wrap items-end justify-between gap-4", className)}>
      <div className="flex min-w-0 flex-col gap-1.5">
        {eyebrow ? <p className="label-caps">{eyebrow}</p> : null}
        <h1 className="text-2xl leading-tight font-semibold tracking-tight text-ink">{title}</h1>
        {subtitle ? <p className="text-[13px] text-ink-3">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  )
}
