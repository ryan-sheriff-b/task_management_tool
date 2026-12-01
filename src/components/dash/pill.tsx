import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/**
 * Status tones. Colour only ever tints the mark (icon, dot, 12% background). The text stays ink,
 * and every band or status also carries a text label, so colour is never the only signal.
 */
export type Tone = "good" | "warning" | "serious" | "critical" | "info" | "muted" | "neutral"

const TONE_CLASS: Record<Tone, string> = {
  good: "tone-good",
  warning: "tone-warning",
  serious: "tone-serious",
  critical: "tone-critical",
  info: "tone-info",
  muted: "tone-muted",
  neutral: "tone-neutral",
}

export function toneClass(tone: Tone): string {
  return TONE_CLASS[tone]
}

type PillProps = {
  tone?: Tone
  icon?: ReactNode
  children: ReactNode
  className?: string
}

/** Tinted status pill: 12% tone background, tone-coloured icon, ink text. */
export function Pill({ tone = "neutral", icon, children, className }: PillProps) {
  return (
    <span
      className={cn(
        "tint inline-flex items-center gap-[7px] rounded-full py-1 pr-2.5 pl-[9px] text-xs leading-none font-medium whitespace-nowrap text-ink",
        toneClass(tone),
        className,
      )}
    >
      {icon ? (
        <span aria-hidden="true" className="inline-flex shrink-0 text-(--tone) [&>svg]:size-3 [&>svg]:[stroke-width:2.2]">
          {icon}
        </span>
      ) : null}
      {children}
    </span>
  )
}

/** Smaller tinted label for phases, statuses and inline metadata. */
export function Tag({ tone = "neutral", icon, children, className }: PillProps) {
  return (
    <span
      className={cn(
        "tint inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] leading-none font-medium whitespace-nowrap text-ink",
        toneClass(tone),
        className,
      )}
    >
      {icon ? (
        <span aria-hidden="true" className="inline-flex shrink-0 text-(--tone) [&>svg]:size-[11px] [&>svg]:[stroke-width:2.2]">
          {icon}
        </span>
      ) : null}
      {children}
    </span>
  )
}

/** A 7px status dot. Decorative: pair it with text. */
export function Dot({ tone = "muted", className }: { tone?: Tone; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block size-[7px] shrink-0 rounded-full bg-(--tone)", toneClass(tone), className)}
    />
  )
}

/** Neutral chip for projects and other identifiers that are too many to colour. */
export function Chip({ children, className, title }: { children: ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex max-w-full items-center overflow-hidden rounded-full border border-border bg-control px-2.5 py-[3px] text-xs text-ink-2 text-ellipsis whitespace-nowrap",
        className,
      )}
    >
      {children}
    </span>
  )
}
