import type { ReactNode } from "react"
import { cn } from "@/lib/utils"
import { Meter } from "./meter"
import { toneClass, type Tone } from "./pill"

type StatTileProps = {
  label: string
  icon?: ReactNode
  value: ReactNode
  unit?: string
  /** Quiet line under the value, e.g. "Available in block 5". */
  meta?: ReactNode
  /** Tinted note. The tone colours the icon only; the text stays ink. */
  note?: { tone: Tone; icon?: ReactNode; text: ReactNode }
  meter?: { value: number; tone?: Tone }
  /** Dense variant for a row of count tiles: smaller padding and value, one-line meta. */
  compact?: boolean
  className?: string
}

/** KPI tile: label-caps header, 34px tabular value, optional meter, and a foot pinned to the bottom. */
export function StatTile({ label, icon, value, unit, meta, note, meter, compact = false, className }: StatTileProps) {
  if (compact) {
    return (
      <article aria-label={label} className={cn("surface surface-hover flex min-w-0 flex-col gap-1 px-4 py-3.5", className)}>
        <div className="flex items-center justify-between gap-2">
          <span className="label-caps truncate text-[11px]">{label}</span>
          {icon ? (
            <span aria-hidden="true" className="inline-flex text-ink-3 [&>svg]:size-3.5">
              {icon}
            </span>
          ) : null}
        </div>
        <p className="num flex items-baseline gap-1 text-2xl leading-tight font-semibold tracking-[-0.02em] text-ink">
          <span>{value}</span>
          {unit ? <span className="text-xs font-medium tracking-normal text-ink-3">{unit}</span> : null}
        </p>
        {meter ? <Meter value={meter.value} tone={meter.tone} label={label} /> : null}
        {note ? (
          <p className={cn("flex min-w-0 items-center gap-1.5 text-xs font-medium text-ink", toneClass(note.tone))}>
            <span aria-hidden="true" className="inline-block size-[7px] shrink-0 rounded-full bg-(--tone)" />
            <span className="truncate">{note.text}</span>
          </p>
        ) : null}
        {meta ? <p className="truncate text-xs text-ink-3">{meta}</p> : null}
      </article>
    )
  }

  return (
    <article
      aria-label={label}
      className={cn("surface surface-hover flex min-h-[168px] min-w-0 flex-col gap-3 p-6", className)}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="label-caps">{label}</span>
        {icon ? (
          <span aria-hidden="true" className="inline-flex text-ink-3 [&>svg]:size-4">
            {icon}
          </span>
        ) : null}
      </div>
      <p className="num flex flex-wrap items-baseline gap-1.5 text-[34px] leading-[1.1] font-semibold tracking-[-0.02em] text-ink">
        <span>{value}</span>
        {unit ? <span className="text-[15px] font-medium tracking-normal text-ink-3">{unit}</span> : null}
      </p>
      {meter ? <Meter value={meter.value} tone={meter.tone} label={label} /> : null}
      {note || meta ? (
        <div className="mt-auto flex flex-col gap-2.5 pt-1">
          {note ? (
            <p
              className={cn(
                "tint inline-flex max-w-full items-center gap-2 self-start rounded-lg px-2.5 py-1.5 text-[13px] text-ink-2",
                toneClass(note.tone),
              )}
            >
              {note.icon ? (
                <span aria-hidden="true" className="inline-flex shrink-0 text-(--tone) [&>svg]:size-3.5">
                  {note.icon}
                </span>
              ) : null}
              <span>{note.text}</span>
            </p>
          ) : null}
          {meta ? <p className="text-[13px] text-ink-2">{meta}</p> : null}
        </div>
      ) : null}
    </article>
  )
}
