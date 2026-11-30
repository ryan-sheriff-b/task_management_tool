import { Fragment, type ReactNode } from "react"
import { cn } from "@/lib/utils"

type DefinitionListProps = {
  items: { label: ReactNode; value: ReactNode }[]
  className?: string
}

/** Label / value pairs: quiet ink-3 labels in the first column, ink values in the second. */
export function DefinitionList({ items, className }: DefinitionListProps) {
  return (
    <dl className={cn("grid grid-cols-[minmax(0,max-content)_minmax(0,1fr)] gap-x-6 gap-y-2.5 text-[13px]", className)}>
      {items.map((item, index) => (
        <Fragment key={index}>
          <dt className="text-ink-3">{item.label}</dt>
          <dd className="min-w-0 break-words whitespace-pre-wrap text-ink">{item.value}</dd>
        </Fragment>
      ))}
    </dl>
  )
}
